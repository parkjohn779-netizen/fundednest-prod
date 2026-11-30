import { Server as HttpServer } from 'http';
import IORedis from 'ioredis';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import { getAllowedOrigins } from '../config/allowedOrigins';
import { logger } from '../config/logger';
import { redisConnectionOptions } from '../config/redis';
import { verifyAccessToken } from '../modules/auth/jwt.util';
import { socketBus } from './socketBus';
import { TradingAccount } from '../models/TradingAccount';
import { User } from '../models/User';

const STAFF_ROLES = ['admin', 'super_admin', 'risk_manager'];

function adminRoom() {
  return 'admins';
}

function userRoom(userId: string) {
  return `user:${userId}`;
}

function accountRoom(accountId: string) {
  return `account:${accountId}`;
}

export function initSockets(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: { origin: getAllowedOrigins(), credentials: true },
    // Defaults (25s/20s) mean a silently-dead connection - wifi drop, sleep/
    // wake, network change, all common on a mobile trading session - can
    // take up to 45s to be detected and reconnected, which reads as a
    // frozen/stale chart the whole time. Tightened to a 15s worst case
    // (10s between pings + 5s to wait for a pong) - still generous slack
    // for a genuinely healthy connection under normal jitter, just no
    // longer slow enough to be mistaken for "the platform isn't live."
    pingInterval: 10_000,
    pingTimeout: 5_000,
  });

  // Redis pub/sub adapter: without this, rooms and broadcasts only reach
  // sockets connected to the same process, so horizontally scaled instances
  // behind a load balancer would silently miss events for users connected
  // elsewhere. Dedicated pub/sub connections (can't share the main Redis
  // connection - pub/sub puts a connection in a different mode).
  const pubClient = new IORedis(redisConnectionOptions);
  const subClient = pubClient.duplicate();
  io.adapter(createAdapter(pubClient, subClient));
  pubClient.on('error', (err) => logger.error({ err }, 'Socket.IO Redis adapter (pub) error'));
  subClient.on('error', (err) => logger.error({ err }, 'Socket.IO Redis adapter (sub) error'));

  io.use(async (socket: Socket, next) => {
    const token = socket.handshake.auth?.token as string | undefined;
    if (!token) return next(new Error('Missing access token'));

    try {
      const auth = verifyAccessToken(token);
      // Same check as requireAuth: a suspended user, or one signed out
      // everywhere, must not reconnect on a token that is still in date.
      const user = await User.findById(auth.sub).select('tokenVersion status').lean();
      if (!user || user.tokenVersion !== auth.tokenVersion || user.status !== 'active') {
        return next(new Error('Session is no longer valid'));
      }
      socket.data.auth = auth;
      next();
    } catch {
      next(new Error('Invalid or expired access token'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const auth = socket.data.auth;
    socket.join(userRoom(auth.sub));
    if (auth.role !== 'trader') socket.join(adminRoom());

    const subscribedAccounts = new Set<string>();

    socket.on('subscribe:account', async (accountId: string) => {
      if (typeof accountId !== 'string' || !accountId) return;
      try {
        // Without this ownership check, any authenticated socket could join
        // any account's room and silently stream another trader's live
        // equity/rule/trade events - the websocket equivalent of the IDOR
        // requireAccountOwnership guards against on REST routes.
        if (!STAFF_ROLES.includes(auth.role)) {
          if (subscribedAccounts.size >= 20) return;
          const account = await TradingAccount.findById(accountId).select('userId');
          if (!account || String(account.userId) !== auth.sub) return;
        }
        subscribedAccounts.add(accountId);
        socket.join(accountRoom(accountId));
      } catch (err) {
        // Without this, a DB hiccup here becomes an unhandled rejection -
        // silently logged by the process-level handler while this one
        // client's subscription just never completes, with no signal to
        // retry. Logging it explicitly here at least makes the failure
        // diagnosable instead of indistinguishable from "still connecting."
        logger.error({ err, accountId, userId: auth.sub }, 'Failed to process subscribe:account');
      }
    });

    socket.on('unsubscribe:account', (accountId: string) => {
      subscribedAccounts.delete(accountId);
      socket.leave(accountRoom(accountId));
    });

    socket.on('disconnect', () => {
      logger.debug({ userId: auth.sub }, 'Socket disconnected');
    });
  });

  // Bridge internal service events -> Socket.IO rooms. Kept as a thin
  // adapter so services never depend on Socket.IO directly (see socketBus.ts).
  //
  // `.local.emit` (not `.emit`) here specifically: this fires on every tick
  // for every symbol - by far the hottest, most latency-sensitive broadcast
  // in the app - and `io.emit` would round-trip it through the Redis
  // pub/sub adapter even though it only exists to fan events out to *other*
  // backend replicas. With MARKET_DATA_PROVIDER's WS connection and
  // replicas: 1 (docker-stack.prod.yml) there are no other replicas to
  // reach, so that round-trip was pure added latency on every price update.
  // If this ever scales to >1 backend replica, either switch this back to
  // `io.emit` or (better) ensure only one replica runs the market data feed
  // and have the others subscribe to it, since each replica independently
  // opening its own upstream WS connection would multiply provider API usage.
  socketBus.on('quote:tick', (quote) => io.local.emit('quote:tick', quote));

  socketBus.on('account:equity_update', (payload: { accountId: string }) => {
    io.to(accountRoom(payload.accountId)).emit('account:equity_update', payload);
  });

  socketBus.on('account:scaled', (payload: { accountId: string }) => {
    io.to(accountRoom(payload.accountId)).emit('account:scaled', payload);
  });

  socketBus.on('account:rule_update', (payload: { accountId: string }) => {
    io.to(accountRoom(payload.accountId)).emit('account:rule_update', payload);
  });

  socketBus.on('account:status_change', (payload: { accountId: string }) => {
    io.to(accountRoom(payload.accountId)).emit('account:status_change', payload);
  });

  socketBus.on('trade:update', (payload: { accountId: string }) => {
    io.to(accountRoom(payload.accountId)).emit('trade:update', payload);
  });

  socketBus.on('notification:new', (payload: { userId: string; audience: string }) => {
    if (payload.audience === 'admin') {
      io.to(adminRoom()).emit('notification:new', payload);
    } else {
      io.to(userRoom(String(payload.userId))).emit('notification:new', payload);
    }
  });

  socketBus.on('admin:fraud_alert', (payload) => io.to(adminRoom()).emit('admin:fraud_alert', payload));
  socketBus.on('admin:risk_alert', (payload) => io.to(adminRoom()).emit('admin:risk_alert', payload));
  socketBus.on('admin:payout_alert', (payload) => io.to(adminRoom()).emit('admin:payout_alert', payload));

  // `io.use` only runs once, at handshake - it verifies the JWT's signature
  // and expiry, but a socket left open across a "logout everywhere", a
  // password change, or a fraud/risk suspension keeps streaming that user's
  // live equity/positions/rule-breach events indefinitely, since nothing
  // else ever re-checks it (the equivalent REST-side gap was already closed
  // in requireAuth by re-checking tokenVersion/status against the DB on
  // every request - sockets have no per-message request cycle to hook that
  // into, so this polls instead, same signal, bounded staleness window).
  const revalidationInterval = setInterval(async () => {
    const sockets = await io.fetchSockets();
    if (sockets.length === 0) return;

    const userIds = [...new Set(sockets.map((s) => s.data.auth.sub as string))];
    const users = await User.find({ _id: { $in: userIds } }).select('tokenVersion status');
    const usersById = new Map(users.map((u) => [String(u._id), u]));

    for (const socket of sockets) {
      const auth = socket.data.auth;
      const user = usersById.get(auth.sub);
      if (!user || user.tokenVersion !== auth.tokenVersion || user.status !== 'active') {
        socket.disconnect(true);
      }
    }
  }, 60_000);
  revalidationInterval.unref();

  logger.info('Socket.IO server initialized');
  return io;
}

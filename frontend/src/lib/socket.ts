"use client";

import { io, Socket } from "socket.io-client";
import { SOCKET_URL } from "./config";
import { refreshSession } from "./api";
import { useAuthStore } from "@/store/authStore";

let socket: Socket | null = null;
let currentToken: string | null = null;
let hasConnectedBefore = false;
let pageListenersInstalled = false;

/**
 * Fired on every reconnect (not the first connect) - system sleep and long
 * tab backgrounding both silently kill the underlying transport, and
 * whatever ticked while disconnected is simply gone: the socket resuming
 * doesn't retroactively deliver missed quote/account events. Consumers
 * (useQuotes, the chart, anything else holding "live" state) listen for
 * this to force a fresh fetch/reset instead of quietly continuing to show
 * whatever was last known before the gap.
 */
export const SOCKET_RECONNECTED_EVENT = "fb:socket-reconnected";

function forceReconnectIfNeeded() {
  if (socket && !socket.connected) socket.connect();
}

/**
 * JS timers - including Socket.IO's own ping/pong heartbeat - don't run
 * while the system is asleep, so a laptop waking from sleep can leave the
 * client believing it's still connected for a while after the connection
 * actually died, until the next heartbeat cycle happens to catch it
 * (previously up to 45s, now up to 15s after the server-side ping/pong
 * tuning - still not instant). Forcing an explicit connectivity check the
 * moment the tab becomes visible or the network comes back means recovery
 * starts immediately instead of waiting on that lazy detection.
 */
function installPageListenersOnce() {
  if (pageListenersInstalled || typeof document === "undefined") return;
  pageListenersInstalled = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") forceReconnectIfNeeded();
  });
  window.addEventListener("online", forceReconnectIfNeeded);
}

export function getSocket(accessToken: string): Socket {
  currentToken = accessToken;
  installPageListenersOnce();

  if (socket) {
    if (!socket.connected) socket.connect();
    return socket;
  }

  socket = io(SOCKET_URL, {
    // A function (not a plain object) so a reconnect always resends
    // whatever token is current at that moment, not the one captured when
    // the socket was first constructed - otherwise a rotated/refreshed
    // access token never reaches the server after the first reconnect.
    auth: (cb) => cb({ token: currentToken }),
    transports: ["websocket"],
    autoConnect: true,
  });

  socket.on("connect", () => {
    if (hasConnectedBefore) window.dispatchEvent(new Event(SOCKET_RECONNECTED_EVENT));
    hasConnectedBefore = true;
  });

  // The access token is short-lived (15m) and the handshake is only ever
  // checked once, at connect time - so a socket that's been disconnected
  // (system asleep, wifi dropped) for longer than that reconnects with an
  // already-expired token. socket.io-client's own reconnection loop then
  // retries forever on a schedule, but keeps resending that same stale
  // token every time since nothing tells it otherwise - a silent, permanent
  // failure loop that used to require a manual page reload to escape.
  // Refreshing here and reconnecting immediately closes that loop. Anything
  // that isn't an auth rejection (offline, DNS blip, server restart) is left
  // to socket.io's own backoff/retry - refreshing on every network error
  // would risk the token-rotation race guarded against in refreshSession().
  socket.on("connect_error", async (err) => {
    if (!err.message.includes("access token")) return;
    const refreshed = await refreshSession();
    if (refreshed) {
      currentToken = useAuthStore.getState().accessToken;
      socket?.connect();
    }
  });

  return socket;
}

export function disconnectSocket(): void {
  socket?.disconnect();
  socket = null;
  currentToken = null;
  hasConnectedBefore = false;
}

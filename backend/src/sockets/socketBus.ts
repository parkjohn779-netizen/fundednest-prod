import { EventEmitter } from 'events';

export type SocketBusEvent =
  | 'notification:new'
  | 'account:equity_update'
  | 'account:rule_update'
  | 'account:status_change'
  | 'account:scaled'
  | 'trade:update'
  | 'quote:tick'
  | 'admin:fraud_alert'
  | 'admin:risk_alert'
  | 'admin:payout_alert';

class SocketBus extends EventEmitter {}

export const socketBus = new SocketBus();
socketBus.setMaxListeners(50);

export function emitToSocketBus(event: SocketBusEvent, payload: unknown) {
  socketBus.emit(event, payload);
}

import { Schema, model, Document, Types } from 'mongoose';

export type TicketCategory = 'account_billing' | 'trading_platform' | 'payouts' | 'rules' | 'technical' | 'other';
/** open = waiting on support; answered = support replied, waiting on trader; resolved = closed (trader or staff). A trader reply on an answered/resolved ticket reopens it. */
export type TicketStatus = 'open' | 'answered' | 'resolved';

export interface ITicketMessage {
  authorId: Types.ObjectId;
  authorRole: 'trader' | 'staff';
  body: string;
  createdAt: Date;
}

export interface ISupportTicket extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  tradingAccountId?: Types.ObjectId;
  category: TicketCategory;
  subject: string;
  status: TicketStatus;
  messages: ITicketMessage[];
  resolvedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ticketMessageSchema = new Schema<ITicketMessage>(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    authorRole: { type: String, enum: ['trader', 'staff'], required: true },
    body: { type: String, required: true, maxlength: 5000 },
    createdAt: { type: Date, default: () => new Date() },
  },
  { _id: false },
);

const supportTicketSchema = new Schema<ISupportTicket>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tradingAccountId: { type: Schema.Types.ObjectId, ref: 'TradingAccount' },
    category: { type: String, enum: ['account_billing', 'trading_platform', 'payouts', 'rules', 'technical', 'other'], required: true },
    subject: { type: String, required: true, maxlength: 200 },
    status: { type: String, enum: ['open', 'answered', 'resolved'], default: 'open', index: true },
    messages: { type: [ticketMessageSchema], required: true },
    resolvedAt: { type: Date },
  },
  { timestamps: true },
);

supportTicketSchema.index({ userId: 1, createdAt: -1 });
supportTicketSchema.index({ status: 1, updatedAt: -1 });

export const SupportTicket = model<ISupportTicket>('SupportTicket', supportTicketSchema);

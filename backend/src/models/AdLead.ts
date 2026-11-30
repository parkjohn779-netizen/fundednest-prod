import { Schema, model, Document, Types } from 'mongoose';

export interface IAdLead extends Document {
  _id: Types.ObjectId;
  name: string;
  mobile: string;
  email: string;
  accountType: 'one_step' | 'two_step' | 'instant_funding';
  accountSize: number;
  country: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  fbclid?: string;
  forwardedToSheet: boolean;
  createdAt: Date;
}

const adLeadSchema = new Schema<IAdLead>(
  {
    name: { type: String, required: true, trim: true },
    mobile: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    accountType: { type: String, required: true, enum: ['one_step', 'two_step', 'instant_funding'] },
    accountSize: { type: Number, required: true },
    country: { type: String, required: true, trim: true },
    utmSource: { type: String, trim: true },
    utmMedium: { type: String, trim: true },
    utmCampaign: { type: String, trim: true },
    fbclid: { type: String, trim: true },
    // Tracks whether the Pabbly Connect forward (-> Google Sheets) actually
    // succeeded - the lead is always saved here first regardless, so a
    // Pabbly outage never loses a paid-ad lead, but this flag lets an admin
    // spot and manually re-forward any that failed.
    forwardedToSheet: { type: Boolean, default: false },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
);

adLeadSchema.index({ createdAt: -1 });

export const AdLead = model<IAdLead>('AdLead', adLeadSchema);

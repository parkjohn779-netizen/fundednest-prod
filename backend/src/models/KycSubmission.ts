import { Schema, model, Document, Types } from 'mongoose';

export type KycStatus = 'pending' | 'approved' | 'rejected';
export type KycDocumentKind = 'identity' | 'address';

export interface IKycSubmission extends Document {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  status: KycStatus;
  documents: { kind: KycDocumentKind; fileId: Types.ObjectId; filename: string; contentType: string; size: number }[];
  reviewedBy?: Types.ObjectId;
  reviewNote?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const kycSubmissionSchema = new Schema<IKycSubmission>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    documents: [
      {
        kind: { type: String, enum: ['identity', 'address'], required: true },
        fileId: { type: Schema.Types.ObjectId, required: true },
        filename: { type: String, required: true },
        contentType: { type: String, required: true },
        size: { type: Number, required: true },
      },
    ],
    reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    reviewNote: { type: String },
    reviewedAt: { type: Date },
  },
  { timestamps: true },
);

// One open submission per trader at a time.
kycSubmissionSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: 'pending' } });

export const KycSubmission = model<IKycSubmission>('KycSubmission', kycSubmissionSchema);

import mongoose, { Types } from 'mongoose';
import { Readable } from 'stream';
import { KycSubmission, KycDocumentKind } from '../../models/KycSubmission';
import { User } from '../../models/User';
import { AppError } from '../../common/errors/AppError';
import { AuditService } from '../audit/audit.service';
import { NotificationService } from '../notifications/notification.service';
import { EmailService } from '../notifications/email.service';
import { renderEmailLayout } from '../notifications/templates/emailLayout';
import { env } from '../../config/env';

export const MAX_KYC_FILE_BYTES = 8 * 1024 * 1024;

/**
 * Checked against the file's first bytes, not the name or the browser's
 * claim: these files are opened by staff, so a script dressed up as a PDF
 * must not get through.
 */
const SIGNATURES: { contentType: string; matches: (b: Buffer) => boolean }[] = [
  { contentType: 'image/jpeg', matches: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { contentType: 'image/png', matches: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  { contentType: 'application/pdf', matches: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
];

export function detectDocumentType(buffer: Buffer): string | null {
  return SIGNATURES.find((s) => s.matches(buffer))?.contentType ?? null;
}

// Identity documents stay in the database, which Atlas encrypts at rest,
// rather than on the server's disk, which a rebuild would lose.
function bucket() {
  if (!mongoose.connection.db) throw new Error('Database is not connected');
  return new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: 'kycDocuments' });
}

function store(file: { buffer: Buffer; originalname: string }, contentType: string, userId: string): Promise<Types.ObjectId> {
  return new Promise((resolve, reject) => {
    const upload = bucket().openUploadStream(file.originalname, { metadata: { userId, contentType } });
    Readable.from(file.buffer).pipe(upload).on('error', reject).on('finish', () => resolve(upload.id as Types.ObjectId));
  });
}

async function notify(userId: string, approved: boolean, note?: string) {
  const title = approved ? 'Identity verified' : 'Identity verification needs another look';
  const message = approved
    ? 'Your identity is verified. You can now request payouts.'
    : `Your documents couldn't be accepted${note ? `: ${note}` : '.'} Please upload them again.`;
  await NotificationService.create({ userId, audience: 'trader', category: 'system', title, message, link: '/dashboard/verification' });
  const user = await User.findById(userId).select('email fullName');
  if (!user) return;
  await EmailService.send({
    to: user.email,
    subject: title,
    html: renderEmailLayout({ preheader: title, heading: title, intro: `Hi ${user.fullName?.split(' ')[0] ?? 'there'}, ${message.charAt(0).toLowerCase()}${message.slice(1)}`, ctaLabel: 'Open Dashboard', ctaHref: `${env.CLIENT_URL}/dashboard/verification` }),
  });
}

export const KycService = {
  async submit(userId: string, files: Partial<Record<KycDocumentKind, { buffer: Buffer; originalname: string; size: number }>>) {
    const user = await User.findById(userId).select('kycStatus');
    if (!user) throw AppError.notFound('User not found');
    if (user.kycStatus === 'approved') throw AppError.badRequest('Your identity is already verified');
    if (await KycSubmission.exists({ userId, status: 'pending' })) throw AppError.badRequest('Your documents are already being reviewed');

    const documents = [];
    for (const kind of ['identity', 'address'] as const) {
      const file = files[kind];
      if (!file) throw AppError.badRequest(`Upload your ${kind === 'identity' ? 'identity document' : 'proof of address'}`);
      const contentType = detectDocumentType(file.buffer);
      if (!contentType) throw AppError.badRequest('Documents must be JPEG, PNG or PDF files');
      documents.push({ kind, fileId: await store(file, contentType, userId), filename: file.originalname.slice(0, 120), contentType, size: file.size });
    }

    const submission = await KycSubmission.create({ userId, documents });
    await User.updateOne({ _id: userId }, { $set: { kycStatus: 'pending' } });
    await AuditService.log({ actorId: userId, action: 'kyc.submitted', targetType: 'KycSubmission', targetId: String(submission._id) });
    return { status: submission.status, submittedAt: submission.createdAt };
  },

  async statusFor(userId: string) {
    const user = await User.findById(userId).select('kycStatus');
    const latest = await KycSubmission.findOne({ userId }).sort({ createdAt: -1 }).select('status reviewNote createdAt reviewedAt');
    return { status: user?.kycStatus ?? 'none', reviewNote: latest?.status === 'rejected' ? latest.reviewNote : undefined, submittedAt: latest?.createdAt };
  },

  async list(status: string | undefined, page: number, limit: number) {
    const query = typeof status === 'string' && ['pending', 'approved', 'rejected'].includes(status) ? { status } : {};
    const [items, total] = await Promise.all([
      KycSubmission.find(query).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).populate('userId', 'fullName email country'),
      KycSubmission.countDocuments(query),
    ]);
    return { items, total };
  },

  async openDocument(submissionId: string, index: number, staffId: string) {
    const submission = await KycSubmission.findById(submissionId);
    const doc = submission?.documents[index];
    if (!submission || !doc) throw AppError.notFound('Document not found');
    // Viewing someone's identity document is itself worth a record.
    await AuditService.log({ actorId: staffId, action: 'kyc.document_viewed', targetType: 'KycSubmission', targetId: submissionId, metadata: { kind: doc.kind } });
    return { stream: bucket().openDownloadStream(doc.fileId), contentType: doc.contentType };
  },

  async review(submissionId: string, staffId: string, decision: 'approved' | 'rejected', note?: string) {
    const submission = await KycSubmission.findOneAndUpdate(
      { _id: submissionId, status: 'pending' },
      { $set: { status: decision, reviewedBy: staffId, reviewNote: note, reviewedAt: new Date() } },
      { new: true },
    );
    if (!submission) throw AppError.badRequest('This submission has already been reviewed');

    await User.updateOne({ _id: submission.userId }, { $set: { kycStatus: decision } });
    await AuditService.log({ actorId: staffId, actorRole: 'admin', action: `kyc.${decision}`, targetType: 'KycSubmission', targetId: submissionId, metadata: { note } });
    await notify(String(submission.userId), decision === 'approved', note);
    return submission;
  },
};

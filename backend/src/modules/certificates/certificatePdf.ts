import PDFDocument from 'pdfkit';
import QRCode from 'qrcode';
import path from 'path';
import { usd } from '../../common/utils/format';

// Landscape, roughly the aspect ratio of the sample certificate designs -
// wide enough to read comfortably as an email attachment or a printed page.
const PAGE_WIDTH = 850;
const PAGE_HEIGHT = 650;
const MARGIN = 34;

const BG = '#0b0f19';
const ACCENT = '#22d3ee';
const GOLD = '#d4af37';
const WHITE = '#f5f7fa';
const MUTED = '#8b93a1';

const LOGO_PATH = path.join(__dirname, '..', '..', 'assets', 'logo.png');

function money(amount: number, currency = 'USD'): string {
  return usd(amount, currency);
}

function drawFrame(doc: PDFKit.PDFDocument, accent: string) {
  doc.rect(0, 0, PAGE_WIDTH, PAGE_HEIGHT).fill(BG);

  const outer = 18;
  const inner = 24;
  doc.rect(outer, outer, PAGE_WIDTH - outer * 2, PAGE_HEIGHT - outer * 2).lineWidth(1.4).strokeColor(accent).stroke();
  doc
    .rect(inner, inner, PAGE_WIDTH - inner * 2, PAGE_HEIGHT - inner * 2)
    .lineWidth(0.6)
    .strokeColor(accent)
    .opacity(0.5)
    .stroke();
  doc.opacity(1);

  // Small corner brackets just inside the outer frame, echoing the ornate
  // corner styling of the reference design without needing SVG import
  // support (not available in this dependency set).
  const bracket = 26;
  const corners: [number, number, number, number][] = [
    [outer + 8, outer + 8, 1, 1],
    [PAGE_WIDTH - outer - 8, outer + 8, -1, 1],
    [outer + 8, PAGE_HEIGHT - outer - 8, 1, -1],
    [PAGE_WIDTH - outer - 8, PAGE_HEIGHT - outer - 8, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    doc
      .moveTo(x, y + bracket * dy)
      .lineTo(x, y)
      .lineTo(x + bracket * dx, y)
      .lineWidth(2)
      .strokeColor(accent)
      .stroke();
  }
}

function drawHeader(doc: PDFKit.PDFDocument, certId: string, badgeLines: string[], accent: string) {
  doc.font('Helvetica').fontSize(9).fillColor(MUTED).text('CERTIFICATE ID', MARGIN + 12, MARGIN + 14);
  doc.font('Helvetica-Bold').fontSize(11).fillColor(accent).text(certId, MARGIN + 12, MARGIN + 27);

  try {
    // The wordmark image is the name, so it is not typed out again.
    doc.image(LOGO_PATH, PAGE_WIDTH / 2 - 90, MARGIN + 40, { width: 180 });
  } catch {
    // Logo asset missing (e.g. a dev environment that never ran the copy
    // step) - fall back to the typed name. This must never fail certificate
    // generation itself.
    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor(WHITE)
      .text('FundedNest', 0, MARGIN + 58, { width: PAGE_WIDTH, align: 'center' });
  }
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor(accent)
    .text('TRADE.  PROVE.  GET FUNDED.', 0, MARGIN + 80, { width: PAGE_WIDTH, align: 'center', characterSpacing: 1 });

  // Right-aligned badge box, mirroring the "DISCIPLINE / CONSISTENCY /
  // EXECUTION" style shield in the reference design's corner.
  const boxW = 130;
  const boxX = PAGE_WIDTH - MARGIN - 12 - boxW;
  const boxY = MARGIN + 10;
  doc.rect(boxX, boxY, boxW, 44).lineWidth(1).strokeColor(accent).stroke();
  doc
    .font('Helvetica-Bold')
    .fontSize(8)
    .fillColor(accent)
    .text(badgeLines.join('  •  '), boxX + 8, boxY + 16, { width: boxW - 16, align: 'center' });
}

function drawFooter(doc: PDFKit.PDFDocument, qrPng: Buffer, verifyUrl: string, sealLabel: string, accent: string, disclaimer: string) {
  const y = PAGE_HEIGHT - MARGIN - 96;

  doc.moveTo(MARGIN + 12, y).lineTo(PAGE_WIDTH - MARGIN - 12, y).lineWidth(0.5).strokeColor(MUTED).opacity(0.4).stroke();
  doc.opacity(1);

  // QR + verify link, bottom-left.
  doc.image(qrPng, MARGIN + 12, y + 14, { width: 58, height: 58 });
  doc.font('Helvetica-Bold').fontSize(9).fillColor(WHITE).text('VERIFY CERTIFICATE', MARGIN + 80, y + 18);
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('Scan the QR code or visit', MARGIN + 80, y + 32);
  doc.font('Helvetica').fontSize(8).fillColor(accent).text(verifyUrl, MARGIN + 80, y + 44, { width: 220 });

  // Seal, bottom-center.
  const cx = PAGE_WIDTH / 2;
  const cy = y + 44;
  doc.circle(cx, cy, 37).lineWidth(1.5).strokeColor(accent).stroke();
  doc.circle(cx, cy, 32).lineWidth(0.6).strokeColor(accent).dash(2, { space: 2 }).stroke();
  doc.undash();
  doc
    .font('Helvetica-Bold')
    .fontSize(6.5)
    .fillColor(accent)
    .text('FUNDEDNEST', cx - 28, cy - 19, { width: 56, align: 'center' });
  doc
    .font('Helvetica-Bold')
    .fontSize(7.5)
    .fillColor(WHITE)
    .text(sealLabel, cx - 28, cy - 8, { width: 56, align: 'center', lineGap: -1 });
  doc
    .font('Helvetica')
    .fontSize(6)
    .fillColor(accent)
    .text('VERIFIED', cx - 28, cy + 15, { width: 56, align: 'center' });

  // Signature block, bottom-right.
  const sigX = PAGE_WIDTH - MARGIN - 12 - 170;
  doc.font('Helvetica-Bold').fontSize(12).fillColor(WHITE).text('FundedNest', sigX, y + 14, { width: 170, align: 'right' });
  doc.moveTo(sigX, y + 30).lineTo(sigX + 170, y + 30).lineWidth(0.5).strokeColor(MUTED).stroke();
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('RISK TEAM', sigX, y + 34, { width: 170, align: 'right' });
  doc.font('Helvetica-Bold').fontSize(8).fillColor(accent).text('FUNDEDNEST', sigX, y + 46, { width: 170, align: 'right' });

  doc
    .font('Helvetica')
    .fontSize(7)
    .fillColor(MUTED)
    .text(disclaimer, MARGIN + 40, PAGE_HEIGHT - MARGIN - 22, { width: PAGE_WIDTH - MARGIN * 2 - 80, align: 'center' });
}

function drawStatsRow(doc: PDFKit.PDFDocument, y: number, stats: { label: string; value: string }[], accent: string) {
  const usableWidth = PAGE_WIDTH - MARGIN * 2 - 80;
  const cellWidth = usableWidth / stats.length;
  stats.forEach((stat, i) => {
    const x = MARGIN + 40 + cellWidth * i;
    doc.circle(x + 14, y + 14, 12).lineWidth(1).strokeColor(accent).stroke();
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(stat.label.toUpperCase(), x, y + 34, { width: cellWidth - 12 });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(WHITE).text(stat.value, x, y + 46, { width: cellWidth - 12 });
  });
}

async function qrBuffer(verifyUrl: string): Promise<Buffer> {
  return QRCode.toBuffer(verifyUrl, { type: 'png', width: 300, margin: 1 });
}

export interface PhaseClearanceCertificateInput {
  certId: string;
  traderName: string;
  phaseLabel: string;
  accountSize: number;
  profitTargetPercent: number;
  dailyLossPercent: number;
  clearedAt: Date;
  verifyUrl: string;
}

export async function buildPhaseClearanceCertificatePdf(input: PhaseClearanceCertificateInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: [PAGE_WIDTH, PAGE_HEIGHT], margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const qr = await qrBuffer(input.verifyUrl);

  drawFrame(doc, ACCENT);
  drawHeader(doc, input.certId, ['DISCIPLINE', 'CONSISTENCY', 'EXECUTION'], ACCENT);

  doc
    .font('Helvetica-Bold')
    .fontSize(30)
    .fillColor(WHITE)
    .text('PHASE CLEARANCE', 0, 172, { width: PAGE_WIDTH, align: 'center' });
  doc
    .font('Helvetica-Bold')
    .fontSize(30)
    .fillColor(ACCENT)
    .text('CERTIFICATE', 0, 206, { width: PAGE_WIDTH, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text('THIS IS TO CERTIFY THAT', 0, 254, { width: PAGE_WIDTH, align: 'center', characterSpacing: 1.5 });

  doc.font('Helvetica-Bold').fontSize(28).fillColor(WHITE).text(input.traderName, 0, 272, { width: PAGE_WIDTH, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text('has successfully cleared the evaluation and demonstrated exceptional trading skill, discipline, and risk management.', MARGIN + 60, 312, {
      width: PAGE_WIDTH - MARGIN * 2 - 120,
      align: 'center',
    });

  const badgeY = 352;
  const badgeText = input.phaseLabel.toUpperCase();
  doc.font('Helvetica-Bold').fontSize(13);
  const badgeTextWidth = doc.widthOfString(badgeText);
  const badgeWidth = badgeTextWidth + 90;
  const badgeX = PAGE_WIDTH / 2 - badgeWidth / 2;
  doc.moveTo(badgeX, badgeY + 12).lineTo(badgeX + 26, badgeY).lineTo(badgeX + 26, badgeY + 24).fill(ACCENT);
  doc
    .moveTo(badgeX + badgeWidth, badgeY + 12)
    .lineTo(badgeX + badgeWidth - 26, badgeY)
    .lineTo(badgeX + badgeWidth - 26, badgeY + 24)
    .fill(ACCENT);
  doc.rect(badgeX + 26, badgeY, badgeWidth - 52, 24).strokeColor(ACCENT).lineWidth(1).stroke();
  doc.fillColor(ACCENT).text(badgeText, badgeX, badgeY + 6, { width: badgeWidth, align: 'center' });

  drawStatsRow(
    doc,
    412,
    [
      { label: 'Account Size', value: money(input.accountSize) },
      { label: 'Profit Target', value: `${input.profitTargetPercent}%` },
      { label: 'Max Daily Loss', value: `${input.dailyLossPercent}%` },
      { label: 'Date Cleared', value: input.clearedAt.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }) },
    ],
    ACCENT,
  );

  drawFooter(
    doc,
    qr,
    input.verifyUrl.replace(/^https?:\/\//, ''),
    'VERIFIED &\nAPPROVED',
    ACCENT,
    'Trading involves risk. This certificate is issued upon successful completion of our evaluation process and is not a guarantee of future performance.',
  );

  doc.end();
  return done;
}

export interface PayoutCertificateInput {
  certId: string;
  traderName: string;
  accountSize: number;
  accountType: string;
  payoutAmount: number;
  currency: string;
  profitSplitPercent: number;
  payoutDate: Date;
  paymentMethod: string;
  verifyUrl: string;
}

export async function buildPayoutCertificatePdf(input: PayoutCertificateInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: [PAGE_WIDTH, PAGE_HEIGHT], margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const qr = await qrBuffer(input.verifyUrl);

  drawFrame(doc, GOLD);
  drawHeader(doc, input.certId, ['REAL TRADERS', 'REAL PAYOUTS'], GOLD);

  doc.font('Helvetica-Bold').fontSize(30).fillColor(WHITE).text('PAYOUT', 0, 168, { width: PAGE_WIDTH, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(30).fillColor(GOLD).text('CERTIFICATE', 0, 202, { width: PAGE_WIDTH, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text('PROUDLY PRESENTED TO', 0, 250, { width: PAGE_WIDTH, align: 'center', characterSpacing: 1.5 });

  doc.font('Helvetica-Bold').fontSize(28).fillColor(WHITE).text(input.traderName, 0, 268, { width: PAGE_WIDTH, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text('for successfully achieving consistent performance and receiving a payout from FundedNest.', MARGIN + 60, 308, {
      width: PAGE_WIDTH - MARGIN * 2 - 120,
      align: 'center',
    });

  const panelY = 340;
  const panelW = 340;
  const panelX = PAGE_WIDTH / 2 - panelW / 2;
  doc.rect(panelX, panelY, panelW, 62).strokeColor(GOLD).lineWidth(1).stroke();
  doc
    .font('Helvetica')
    .fontSize(8)
    .fillColor(MUTED)
    .text('PAYOUT AMOUNT', panelX, panelY + 10, { width: panelW, align: 'center', characterSpacing: 1 });
  doc
    .font('Helvetica-Bold')
    .fontSize(26)
    .fillColor(GOLD)
    .text(money(input.payoutAmount, input.currency), panelX, panelY + 24, { width: panelW, align: 'center' });

  drawStatsRow(
    doc,
    420,
    [
      { label: 'Account Size', value: money(input.accountSize) },
      { label: 'Account Type', value: input.accountType },
      { label: 'Profit Split', value: `${input.profitSplitPercent}%` },
      { label: 'Payout Date', value: input.payoutDate.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }) },
      { label: 'Method', value: input.paymentMethod },
    ],
    GOLD,
  );

  drawFooter(
    doc,
    qr,
    input.verifyUrl.replace(/^https?:\/\//, ''),
    'VERIFIED\nPAYOUT',
    GOLD,
    'Trading involves risk. This payout is from a simulated trading environment and not a guarantee of future performance or earnings.',
  );

  doc.end();
  return done;
}

export interface FundedCertificateInput {
  certId: string;
  traderName: string;
  accountSize: number;
  challengeTypeLabel: string;
  profitSplitPercent: number;
  issuedAt: Date;
  verifyUrl: string;
}

/** Same visual shell as buildPhaseClearanceCertificatePdf, for the final funded-account milestone (a different record - Certificate, not PhaseClearanceCertificate - with a different set of fields to show). */
export async function buildFundedCertificatePdf(input: FundedCertificateInput): Promise<Buffer> {
  const doc = new PDFDocument({ size: [PAGE_WIDTH, PAGE_HEIGHT], margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const qr = await qrBuffer(input.verifyUrl);

  drawFrame(doc, ACCENT);
  drawHeader(doc, input.certId, ['DISCIPLINE', 'CONSISTENCY', 'EXECUTION'], ACCENT);

  doc.font('Helvetica-Bold').fontSize(30).fillColor(WHITE).text('FUNDED TRADER', 0, 172, { width: PAGE_WIDTH, align: 'center' });
  doc.font('Helvetica-Bold').fontSize(30).fillColor(ACCENT).text('CERTIFICATE', 0, 206, { width: PAGE_WIDTH, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text('THIS IS TO CERTIFY THAT', 0, 254, { width: PAGE_WIDTH, align: 'center', characterSpacing: 1.5 });

  doc.font('Helvetica-Bold').fontSize(28).fillColor(WHITE).text(input.traderName, 0, 272, { width: PAGE_WIDTH, align: 'center' });

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(MUTED)
    .text('has successfully completed evaluation and been awarded a funded trading account with FundedNest.', MARGIN + 60, 312, {
      width: PAGE_WIDTH - MARGIN * 2 - 120,
      align: 'center',
    });

  const badgeY = 352;
  const badgeText = 'FUNDED ACCOUNT';
  doc.font('Helvetica-Bold').fontSize(13);
  const badgeTextWidth = doc.widthOfString(badgeText);
  const badgeWidth = badgeTextWidth + 90;
  const badgeX = PAGE_WIDTH / 2 - badgeWidth / 2;
  doc.moveTo(badgeX, badgeY + 12).lineTo(badgeX + 26, badgeY).lineTo(badgeX + 26, badgeY + 24).fill(ACCENT);
  doc
    .moveTo(badgeX + badgeWidth, badgeY + 12)
    .lineTo(badgeX + badgeWidth - 26, badgeY)
    .lineTo(badgeX + badgeWidth - 26, badgeY + 24)
    .fill(ACCENT);
  doc.rect(badgeX + 26, badgeY, badgeWidth - 52, 24).strokeColor(ACCENT).lineWidth(1).stroke();
  doc.fillColor(ACCENT).text(badgeText, badgeX, badgeY + 6, { width: badgeWidth, align: 'center' });

  drawStatsRow(
    doc,
    412,
    [
      { label: 'Account Size', value: money(input.accountSize) },
      { label: 'Challenge Type', value: input.challengeTypeLabel },
      { label: 'Profit Split', value: `${input.profitSplitPercent}%` },
      { label: 'Date Funded', value: input.issuedAt.toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' }) },
    ],
    ACCENT,
  );

  drawFooter(
    doc,
    qr,
    input.verifyUrl.replace(/^https?:\/\//, ''),
    'VERIFIED &\nAPPROVED',
    ACCENT,
    'Trading involves risk. This certificate is issued upon successful completion of our evaluation process and is not a guarantee of future performance.',
  );

  doc.end();
  return done;
}

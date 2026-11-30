import PDFDocument from 'pdfkit';
import { ITradingAccount } from '../../models/TradingAccount';
import { usdCompact } from '../../common/utils/format';

const INDIGO = '#4f46e5';
const CYAN = '#06b6d4';
const INK = '#111827';
const MUTED = '#6b7280';
const BORDER = '#e5e7eb';

const ACCOUNT_KIND_LABEL: Record<string, string> = {
  one_step: 'One Step Challenge',
  two_step: 'Two Step Challenge',
  instant_funding: 'Instant Funding',
  demo: 'Demo Account',
  live: 'Live Funded Account',
  sponsored: 'Sponsored Account',
};

const LEFT = 50;
const CONTENT_WIDTH = 495;

// pdfkit's Helvetica* built-ins use WinAnsiEncoding, which has no glyph for
// U+2192 (renders as a garbled control character) - stick to ASCII for
// anything that isn't already known to be in that encoding (± and % are).
function arrow(): string {
  return '->';
}

function row(doc: PDFKit.PDFDocument, label: string, value: string) {
  const y = doc.y;
  doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(label, LEFT, y, { width: 240 });
  doc.font('Helvetica-Bold').fontSize(10).fillColor(INK).text(value, LEFT + 250, y, { width: CONTENT_WIDTH - 250, align: 'right' });
  // Explicit-position text() calls don't restore pdfkit's implicit text
  // cursor, so any *unpositioned* .text() call right after this one - e.g.
  // sectionHeading's title, or a free-flowing paragraph - would otherwise
  // start from x=340ish (this row's value column) with a much narrower
  // remaining width, wrapping/clipping every line after the first table.
  doc.x = LEFT;
  doc.moveDown(0.6);
}

function sectionHeading(doc: PDFKit.PDFDocument, title: string) {
  doc.x = LEFT;
  doc.moveDown(0.8);
  doc.font('Helvetica-Bold').fontSize(12).fillColor(INK).text(title, LEFT, doc.y, { width: CONTENT_WIDTH });
  doc.moveTo(LEFT, doc.y + 2).lineTo(LEFT + CONTENT_WIDTH, doc.y + 2).strokeColor(BORDER).lineWidth(1).stroke();
  doc.moveDown(0.6);
}

/**
 * Builds a one-account "how you can and can't trade this" PDF from the same
 * ruleSet a account was actually provisioned with - not a generic static
 * document - so the numbers in the attachment can never drift from what's
 * actually enforced on the account.
 */
export async function buildRulesGuidePdf(account: ITradingAccount, traderName: string): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 50, bottom: 50, left: 50, right: 50 } });
  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const rs = account.ruleSet;
  const kindLabel = ACCOUNT_KIND_LABEL[account.accountKind] ?? account.accountKind.replace(/_/g, ' ');

  // Header band
  doc.rect(0, 0, doc.page.width, 90).fill(INDIGO);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(20).text('FundedNest', 50, 32);
  doc.fillColor('#ffffff').font('Helvetica').fontSize(12).text('Trading Rules Guide', 50, 58);
  doc.fillColor(INK).moveDown();
  doc.y = 115;
  doc.x = LEFT;

  doc.font('Helvetica').fontSize(10).fillColor(MUTED).text(`Prepared for ${traderName} · Generated ${new Date().toDateString()}`, LEFT, doc.y, { width: CONTENT_WIDTH });
  doc.moveDown(1);

  sectionHeading(doc, 'Account Overview');
  row(doc, 'Account number', account.accountNumber);
  row(doc, 'Account type', kindLabel);
  row(doc, 'Account size', `${usdCompact(account.accountSize)}`);
  row(doc, 'Leverage', `1:${account.leverage}`);
  row(doc, 'Profit split', `Up to ${account.profitSplit}%`);

  sectionHeading(doc, 'Profit Targets & Risk Limits');
  if (rs.profitTargetPhase1 > 0) {
    row(
      doc,
      'Profit target',
      rs.profitTargetPhase2 ? `Phase 1: ${rs.profitTargetPhase1}%  ${arrow()}  Phase 2: ${rs.profitTargetPhase2}%` : `${rs.profitTargetPhase1}%`,
    );
  }
  row(doc, 'Maximum daily loss', `${rs.dailyLossPercent}% of start-of-day balance`);
  row(doc, 'Maximum total loss', `${rs.totalLossPercent}% of initial balance (static floor)`);
  row(doc, 'Minimum trading days', `${rs.minTradingDays} day${rs.minTradingDays === 1 ? '' : 's'}`);
  row(doc, 'Consistency rule', `No single day may exceed ${rs.consistencyRulePercent}% of total profit`);

  sectionHeading(doc, 'Trading Conditions');
  row(doc, 'Max open positions', String(rs.maxPositions));
  row(doc, 'Max lot size per position', String(rs.maxLotSize));
  row(doc, 'Lot size consistency required', rs.lotSizeConsistency ? 'Yes' : 'No');
  row(doc, 'News trading', rs.newsTradingAllowed ? 'Allowed' : `Not allowed (±${rs.newsBufferMinutes} min around high-impact releases)`);
  row(doc, 'Weekend holding', rs.weekendHoldingAllowed ? 'Allowed' : 'Not allowed - close all positions before the weekly close');
  row(doc, 'Scaling program', account.scalingEnabled ? 'Enabled' : 'Not enabled');

  sectionHeading(doc, 'Prohibited Activities');
  doc.font('Helvetica').fontSize(10).fillColor(INK).text(
    'Accounts found in violation of the rule book are suspended or terminated without a refund. This includes, but is ' +
      'not limited to: arbitrage, latency abuse, tick manipulation, copy-trading or mirroring trades across multiple ' +
      'accounts, using a VPN/proxy to obscure your location, and any use of multiple accounts to circumvent risk limits.',
    LEFT,
    doc.y,
    { width: CONTENT_WIDTH, align: 'left' },
  );

  doc.x = LEFT;
  doc.moveDown(2);
  doc.moveTo(LEFT, doc.y).lineTo(LEFT + CONTENT_WIDTH, doc.y).strokeColor(BORDER).lineWidth(1).stroke();
  doc.moveDown(0.6);
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(
    'This guide reflects the rule set attached to this account at the time it was issued. The full Terms of Service and ' +
      'Risk Disclosure govern every account and take precedence in case of any conflict. Questions? Contact support from ' +
      'your dashboard.',
    LEFT,
    doc.y,
    { width: CONTENT_WIDTH },
  );
  doc.fillColor(CYAN);

  doc.end();
  return done;
}

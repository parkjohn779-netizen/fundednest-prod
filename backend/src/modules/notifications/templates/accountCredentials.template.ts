import { env } from '../../../config/env';
import { renderEmailLayout, EmailSection } from './emailLayout';
import { usd, usdCompact } from '../../../common/utils/format';

export interface AccountCredentialsEmailData {
  fullName: string;
  email: string;
  dashboardPassword?: string;
  accountNumber: string;
  tradingLogin: string;
  tradingPassword: string;
  accountSize: number;
  accountKind: string;
  leverage: number;
  profitTargetPhase1: number;
  profitTargetPhase2?: number;
  dailyLossPercent: number;
  totalLossPercent: number;
  minTradingDays: number;
  invoiceNumber?: string;
  amountPaidUsd?: number;
}

export function renderAccountCredentialsEmail(data: AccountCredentialsEmailData): string {
  const terminalLink = `${env.CLIENT_URL}/dashboard/terminal`;

  const sections: EmailSection[] = [
    ...(data.invoiceNumber
      ? [
          {
            label: 'Order Summary',
            rows: [
              { label: 'Invoice #', value: data.invoiceNumber },
              ...(data.amountPaidUsd !== undefined ? [{ label: 'Amount paid', value: `${usd(data.amountPaidUsd)}` }] : []),
            ],
          } as EmailSection,
        ]
      : []),
    {
      label: 'Dashboard Login',
      rows: [
        { label: 'Email', value: data.email },
        ...(data.dashboardPassword ? [{ label: 'Temporary password', value: data.dashboardPassword }] : []),
      ],
    },
    {
      label: 'Trading Account',
      rows: [
        { label: 'Account number', value: data.accountNumber },
        { label: 'Trading login', value: data.tradingLogin },
        { label: 'Trading password', value: data.tradingPassword },
        { label: 'Account size', value: `${usdCompact(data.accountSize)}` },
        { label: 'Account type', value: data.accountKind.replace(/_/g, ' ') },
        { label: 'Leverage', value: `1:${data.leverage}` },
      ],
    },
    {
      label: 'Rules Summary',
      rows: [
        {
          label: 'Profit target',
          value: data.profitTargetPhase2 ? `${data.profitTargetPhase1}% → ${data.profitTargetPhase2}%` : `${data.profitTargetPhase1}%`,
        },
        { label: 'Daily loss limit', value: `${data.dailyLossPercent}%` },
        { label: 'Total loss limit', value: `${data.totalLossPercent}%` },
        { label: 'Minimum trading days', value: String(data.minTradingDays) },
      ],
    },
  ];

  return renderEmailLayout({
    preheader: `Your trading account ${data.accountNumber} is ready — credentials and rules inside.`,
    heading: `Welcome, ${data.fullName}`,
    intro:
      `Your FundedNest trading account has been provisioned. Below are your dashboard and trading credentials — ` +
      `for your security, change your password on first login and don't forward this email. We've attached a PDF ` +
      `Rules Guide covering everything specific to this account — save it for reference.`,
    sections,
    ctaLabel: 'Open Trading Terminal',
    ctaHref: terminalLink,
  });
}

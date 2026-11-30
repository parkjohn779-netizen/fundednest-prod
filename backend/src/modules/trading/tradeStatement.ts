import { ITrade } from '../../models/Trade';

const COLUMNS = ['Date', 'Symbol', 'Side', 'Action', 'Lot Size', 'Price', 'P/L', 'Balance After', 'Equity After'] as const;

function escapeCsvField(value: string): string {
  if (/[",\n]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function tradesToCsv(trades: ITrade[]): string {
  const rows = trades.map((t) =>
    [
      t.createdAt.toISOString(),
      t.symbol,
      t.side,
      t.action,
      t.lotSize.toString(),
      t.price.toString(),
      t.pnl.toFixed(2),
      t.balanceAfter.toFixed(2),
      t.equityAfter.toFixed(2),
    ]
      .map(escapeCsvField)
      .join(','),
  );

  return [COLUMNS.join(','), ...rows].join('\n');
}

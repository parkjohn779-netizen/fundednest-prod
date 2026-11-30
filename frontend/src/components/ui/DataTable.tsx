import { ReactNode } from "react";

/**
 * A plain table, built for scanning.
 *
 * Three changes from the old one, all toward getting more rows legible at
 * once:
 *
 *  - A sticky header, so the column you are reading stays labelled once a
 *    long table scrolls. The old header left the viewport immediately.
 *  - One rule under the header, and a hover tint for rows, instead of a
 *    border under every row. Ruled lines on every row put a grid between
 *    the reader and the data; the eye follows a row perfectly well without
 *    one.
 *  - Tabular figures, because this table is used for prices, balances and
 *    P&L that update under a live socket, and proportional digits make
 *    those columns twitch on every tick.
 */

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
  className?: string;
}

export function DataTable<T extends { _id: string }>({
  columns,
  rows,
  emptyLabel,
}: {
  columns: Column<T>[];
  rows: T[];
  emptyLabel?: string;
}) {
  if (rows.length === 0) {
    return <p className="py-12 text-center text-sm text-muted">{emptyLabel ?? "Nothing here yet"}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="tabular w-full border-collapse text-left text-[13px]">
        <thead className="sticky top-0 z-10 bg-surface">
          <tr className="border-b border-surface-border">
            {columns.map((col) => (
              <th
                key={col.header}
                scope="col"
                className="whitespace-nowrap px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-2"
              >
                {col.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row._id} className="border-b border-white/[0.04] transition-colors hover:bg-white/[0.03]">
              {columns.map((col) => (
                <td
                  key={col.header}
                  className={`whitespace-nowrap px-3 py-2.5 text-foreground ${col.className ?? ""}`}
                >
                  {col.cell(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

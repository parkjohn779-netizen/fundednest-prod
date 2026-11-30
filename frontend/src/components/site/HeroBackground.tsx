// Self-contained SVG market-chart backdrop for the hero section - no
// external image dependency (nothing to hotlink, nothing that can 404).
// Deliberately deterministic (no Math.random()): this renders on the server
// and hydrates on the client, and any source of real randomness would make
// the two renders disagree, which React flags as a hydration mismatch. A
// couple of out-of-phase sine waves produce something that reads as organic
// market data without actually being random.
function pseudoRandom(i: number, seed: number): number {
  const x = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function makeCandles(count: number, seedOffset: number) {
  const candles: { x: number; open: number; close: number; high: number; low: number; up: boolean }[] = [];
  let value = 50 + seedOffset;
  for (let i = 0; i < count; i++) {
    const drift = Math.sin(i * 0.7 + seedOffset) * 8 + (pseudoRandom(i, seedOffset) - 0.5) * 10;
    const open = value;
    const close = Math.max(15, Math.min(85, value + drift));
    const high = Math.max(open, close) + pseudoRandom(i + 0.5, seedOffset) * 6;
    const low = Math.min(open, close) - pseudoRandom(i + 0.25, seedOffset) * 6;
    candles.push({ x: i, open, close, high, low, up: close >= open });
    value = close;
  }
  return candles;
}

const CANDLES = makeCandles(28, 12);

export function HeroBackground() {
  const candleWidth = 100 / CANDLES.length;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      <svg viewBox="0 0 100 60" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 h-full w-full opacity-[0.07]">
        {CANDLES.map((c, i) => {
          const cx = i * candleWidth + candleWidth / 2;
          const bodyTop = 60 - Math.max(c.open, c.close) * 0.55;
          const bodyBottom = 60 - Math.min(c.open, c.close) * 0.55;
          return (
            <g key={i}>
              <line x1={cx} x2={cx} y1={60 - c.high * 0.55} y2={60 - c.low * 0.55} stroke="var(--foreground)" strokeWidth="0.15" />
              <rect
                x={cx - candleWidth * 0.28}
                y={bodyTop}
                width={candleWidth * 0.56}
                height={Math.max(bodyBottom - bodyTop, 0.4)}
                fill={c.up ? "var(--accent-a)" : "var(--foreground)"}
              />
            </g>
          );
        })}
      </svg>

    </div>
  );
}

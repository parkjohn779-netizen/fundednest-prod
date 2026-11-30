export interface EducationSection {
  heading: string;
  paragraphs: string[];
}

export interface EducationArticle {
  slug: string;
  /** Real date this article was actually added (from git history), used for the Article schema's datePublished - never fabricated. */
  publishedAt: string;
  /** Real date of the most recent substantive content edit (from git history), used for the Article schema's dateModified - omit if unchanged since publishedAt, never just bumped on every deploy. */
  updatedAt?: string;
  title: string;
  description: string;
  readMinutes: number;
  category: string;
  sections: EducationSection[];
}

export const EDUCATION_ARTICLES: EducationArticle[] = [
  {
    slug: "daily-loss-vs-total-loss",
    updatedAt: "2026-08-09",
    publishedAt: "2026-07-13",
    title: "Daily Loss vs. Total Loss: What Actually Ends an Evaluation",
    description: "The two drawdown limits work differently — understanding the difference is the single biggest factor in surviving an evaluation.",
    readMinutes: 5,
    category: "Risk Management",
    sections: [
      {
        heading: "Two different clocks",
        paragraphs: [
          "Every FundedNest account is governed by two separate loss limits, and conflating them is the most common reason traders breach accounts they didn't need to breach.",
          "The daily loss limit resets every trading day at 00:00 server time, measured against your equity at the start of that day. Lose more than 3% within a single day, and the account is breached — regardless of how much profit you'd banked on previous days.",
          "The total loss limit is static. It's measured against your account's original starting balance and never moves, even as your balance grows. A $10,000 account with a 6% total loss limit is breached the moment equity touches $9,400 — on day one or day two hundred, it makes no difference.",
        ],
      },
      {
        heading: "Why this distinction matters",
        paragraphs: [
          "A trader sitting on +15% profit can still get breached by the daily limit on a single bad day, because the daily limit doesn't care about your cumulative profit — only about today's starting equity.",
          "Conversely, the total loss limit is actually more forgiving than it sounds for a profitable trader, because it never moves upward. Some firms trail their max loss limit up with your equity high-water mark, effectively shrinking your risk budget as you make money. FundedNest doesn't do that — your total loss floor stays fixed at your starting balance for the life of the account.",
        ],
      },
      {
        heading: "The practical takeaway",
        paragraphs: [
          "Size positions against the daily limit, not the total limit. On a $10,000 account with a 3% daily limit ($300), a single trade risking more than 1-2% of that account ($100-200) on a stop-loss is usually too aggressive for consistent survival — professional risk management typically caps single-trade risk well inside the daily allowance, not up against it.",
        ],
      },
    ],
  },
  {
    slug: "consistency-rule-explained",
    updatedAt: "2026-08-05",
    publishedAt: "2026-07-13",
    title: "No Consistency Rule: Why We Dropped the Cap on One Step and Two Step",
    description: "Most evaluations cap how much of your profit can come from a single day. FundedNest doesn't — here's why, and what it means for how you trade.",
    readMinutes: 3,
    category: "Rules",
    sections: [
      {
        heading: "What used to be here",
        paragraphs: [
          "One Step and Two Step evaluations no longer cap how much of your total profit can come from a single trading day. Hit your target however you actually trade — one strong session or steady gains spread across weeks both count the same.",
        ],
      },
      {
        heading: "Why we removed it",
        paragraphs: [
          "A consistency cap is meant to filter out one lucky trade, but it also penalizes traders whose real edge shows up in bursts — a clean breakout, a news reaction played correctly, a day the market simply cooperated. We'd rather judge a trader on the two things that actually matter: can you hit the target, and can you do it inside the daily and total loss limits.",
          "This isn't a rule we dropped to make evaluations easier — the daily and total loss limits both got tighter in the same update (see Daily Loss vs. Total Loss). We replaced one rule with two stricter ones.",
        ],
      },
      {
        heading: "What still applies",
        paragraphs: [
          "The daily loss limit, total loss limit, and minimum trading day requirement are unchanged by this and fully enforced. Removing the consistency rule doesn't touch drawdown risk management — that's the part that actually protects your capital and ours.",
          "Instant Funding and Live accounts are a separate case: since they're funded from day one rather than clearing an evaluation, they keep a real 10% consistency rule that applies once funded. It doesn't breach the account — a violation disqualifies that month's scale-up, the same way any other rule violation does.",
        ],
      },
    ],
  },
  {
    slug: "how-prop-firm-funding-works",
    updatedAt: "2026-08-05",
    publishedAt: "2026-07-13",
    title: "How Prop Firm Funding Actually Works",
    description: "What you're really buying when you pay a challenge fee, and why the model works the way it does.",
    readMinutes: 6,
    category: "Getting Started",
    sections: [
      {
        heading: "You're not opening a brokerage account",
        paragraphs: [
          "A challenge fee doesn't buy you a real-money brokerage account. It buys you an evaluation: a live-priced, internally risk-managed account that proves you can trade within a defined risk framework. Prices, spreads, and execution are all real — pulled from the same live market data feed that prices funded accounts — but positions are matched against the firm's own capital and risk book, not routed to an external liquidity provider.",
          "This is the same model nearly every reputable prop firm uses, and it's precisely what makes the economics work: instant funding, no minimum deposit, flexible rule sets, and payouts that aren't gated by a broker's own settlement cycle.",
        ],
      },
      {
        heading: "Where the money actually comes from",
        paragraphs: [
          "When you pass an evaluation and get funded, and later request a payout, that payout is paid from firm revenue — largely the challenge fees paid by the full pool of traders attempting evaluations, the majority of whom don't pass. This is publicly disclosed by virtually every firm in the industry, FundedNest included, because it's simply how the funded-account model is capitalized.",
          "What varies firm to firm is transparency about the actual numbers, and how much of that revenue gets paid back out. FundedNest publishes every real, paid-out payout on the Verified Payouts page — not curated screenshots, not cherry-picked wins, the full ledger.",
        ],
      },
      {
        heading: "What you're actually being evaluated on",
        paragraphs: [
          "Three things: whether you can generate profit (the target), whether you can do it without excessive risk (drawdown limits), and whether you can do it repeatably rather than through variance (the minimum trading day requirement). Pass both, and the firm is making a rational bet that funding you with a larger, risk-managed allocation is profitable for both sides.",
        ],
      },
    ],
  },
  {
    slug: "position-sizing-for-funded-accounts",
    updatedAt: "2026-08-05",
    publishedAt: "2026-07-13",
    title: "Position Sizing for Funded Accounts",
    description: "The math behind translating a percentage risk limit into an actual lot size, with worked examples.",
    readMinutes: 5,
    category: "Risk Management",
    sections: [
      {
        heading: "Start from the daily loss limit, not your gut",
        paragraphs: [
          "The single highest-leverage habit for surviving an evaluation is deriving position size from your daily loss budget mechanically, rather than from a round-number lot size that feels right.",
          "Formula: (Account equity × daily loss % × risk-per-trade fraction) ÷ (stop-loss distance in pips × pip value) = lot size. On a $10,000 account with a 3% daily limit and a policy of risking 20% of that budget per trade, your per-trade risk is $60. If your stop-loss is 30 pips away on EUR/USD (pip value ≈ $10 per standard lot), that's a position size of 0.2 lots.",
        ],
      },
      {
        heading: "Worked example across account sizes",
        paragraphs: [
          "A $25,000 account has a $750 daily budget at 3%. Using the same 20%-of-budget-per-trade policy, that's $150 of risk per trade — meaning the same 30-pip stop now supports 0.5 lots, not because the trader is being more aggressive, but because the account itself is larger.",
          "This is why copying someone else's lot size from a forum post is close to meaningless without knowing their account size and stop distance — the only number that transfers between accounts is the risk percentage, never the lot size itself.",
        ],
      },
      {
        heading: "Building in a margin of error",
        paragraphs: [
          "Professional risk management rarely uses the full daily budget on a single idea. Reserving headroom for a second or third setup on the same day — or for the possibility that the first trade's stop gets slipped in a fast market — is standard practice, and it's the difference between one bad trade ending your day versus ending your account.",
        ],
      },
    ],
  },
  {
    slug: "minimum-trading-days-explained",
    updatedAt: "2026-08-05",
    publishedAt: "2026-07-13",
    title: "Why Minimum Trading Days Exist (And How to Not Get Caught Out By Them)",
    description: "Hitting your profit target early doesn't mean you're done — here's what the minimum trading day requirement is actually checking.",
    readMinutes: 3,
    category: "Rules",
    sections: [
      {
        heading: "The rule",
        paragraphs: [
          "Standard evaluations require a minimum of 5 distinct trading days before you can pass a phase or request a payout (8 days for Instant Funding and Live accounts). A day counts the moment you have at least one open position during that calendar day — it has nothing to do with how long you held the position or how much you traded.",
        ],
      },
      {
        heading: "Why it's there",
        paragraphs: [
          "Without a minimum, a trader could theoretically hit an 8% profit target with one oversized trade in one afternoon and get funded off a single data point. The minimum trading day requirement forces at least a few independent samples of decision-making before funding is granted — it's the one repeatability check we still apply on One Step and Two Step evaluations.",
        ],
      },
      {
        heading: "The practical trap",
        paragraphs: [
          "Traders sometimes hit their profit target on day one and assume they're done, then either stop trading (and wonder why the account won't advance) or, worse, keep trading aggressively out of impatience and give back the profit they already earned. The correct move once you've hit the target early is to trade small, low-risk positions on the remaining required days — just enough to register as a trading day — rather than continuing to swing for more profit you don't need.",
        ],
      },
    ],
  },
  {
    slug: "scaling-plan-explained",
    updatedAt: "2026-08-05",
    publishedAt: "2026-07-15",
    title: "How the FundedNest Scaling Plan Works",
    description: "Grow a funded account's size and profit split automatically with consistent performance — here's the exact mechanics.",
    readMinutes: 4,
    category: "Funded Accounts",
    sections: [
      {
        heading: "What triggers a scale-up",
        paragraphs: [
          "Every funded account is evaluated once a month against a simple test: did realized balance grow by at least 10% during that calendar-month cycle, with zero rule violations recorded (including warnings, not just breaches) since the cycle started?",
          "Pass both conditions and the account size increases 25%, profit split increases 5 percentage points (capped at 90%), and the cycle resets for the next month. Miss either condition and nothing changes except the cycle resetting — a quiet month doesn't cost you anything, it just doesn't advance you.",
        ],
      },
      {
        heading: "Why a single violation resets the count, not just a breach",
        paragraphs: [
          "A breach ends an account outright, so it obviously disqualifies a scaling cycle. But a warning-level violation — a lot-size-consistency flag — doesn't end the account, and it still disqualifies that month's scale-up. The bar for 'clean' month is deliberately stricter than 'still active,' because scaling is a reward for a demonstrably repeatable process, not just for surviving.",
        ],
      },
      {
        heading: "How far it goes",
        paragraphs: [
          "Scaling is capped at 4 increases per account. Four consecutive clean 25% increases compounds a $10,000 account to roughly $24,400 in size, with profit split having climbed from 80% to the 90% cap along the way. There's no faster path through the program — the monthly cadence and the zero-violation bar are both fixed, not something a support request can accelerate.",
        ],
      },
    ],
  },
  {
    slug: "one-step-two-step-instant-funding-compared",
    updatedAt: "2026-08-09",
    publishedAt: "2026-07-15",
    title: "One-Step, Two-Step, or Instant Funding: Which Challenge Type Fits You",
    description: "The three evaluation paths trade off differently on price, speed to funding, and risk allowance — a straight comparison.",
    readMinutes: 5,
    category: "Getting Started",
    sections: [
      {
        heading: "The core trade-off",
        paragraphs: [
          "All three challenge types fund the same account sizes with the same real-time terminal — what differs is how much evaluation stands between paying and trading with funded capital, and that difference is priced accordingly.",
          "Two-Step asks for two profit targets in sequence (typically 8% then 5%) at the lowest fee. One-Step collapses that into a single target (typically 10%), for a moderate fee premium. Instant Funding skips the evaluation target entirely — you're funded from day one — at the highest fee. All three share the same 3%/6% daily/total loss allowance; what tightens on Instant Funding instead is the minimum trading-day count (8 vs. 5) and max lot size. One-Step and Two-Step have no consistency rule at all; Instant Funding carries a real one once funded (10% of a scaling cycle's profit from any single day), since there's no evaluation phase to filter for repeatable performance first.",
        ],
      },
      {
        heading: "Two-Step: the standard path",
        paragraphs: [
          "Best suited to traders who'd rather prove consistency across two smaller targets than one larger one, and who want the most loss-limit room while doing it. It's the slowest route to a funded account but the cheapest entry fee for it.",
        ],
      },
      {
        heading: "One-Step: fewer gates, same allowance",
        paragraphs: [
          "Same 3%/6% daily/total loss room as Two-Step, but a single profit target instead of two sequential ones. Reasonable for a trader confident in hitting a target once without needing a second phase to demonstrate repeatability — you're paying a bit more to skip a step, not for looser rules.",
        ],
      },
      {
        heading: "Instant Funding: paying for immediacy, not looser rules",
        paragraphs: [
          "No profit target to clear before the account is funded and payout-eligible — the daily/total loss allowance is the same 3%/6% as the other two, but the minimum trading-day count is longer and a real consistency rule applies, since there's no evaluation phase to filter for risk discipline first. It's the right choice when getting to a funded account fast matters more than the extra time or looser day-count of the evaluation paths.",
        ],
      },
    ],
  },
  {
    slug: "trailing-stop-loss-explained",
    publishedAt: "2026-07-15",
    title: "Trailing Stops: What They Actually Do And When To Use One",
    description: "A trailing stop locks in gains automatically as price moves in your favor — here's the exact mechanics behind the terminal's implementation.",
    readMinutes: 4,
    category: "Trading Terminal",
    sections: [
      {
        heading: "The mechanics",
        paragraphs: [
          "Set a trailing distance in pips on a position (at open, or added later via Modify) and the terminal recalculates your stop loss on every price tick: for a buy, the new stop is always current bid minus the trail distance; for a sell, current ask plus the trail distance. The stop only ever moves in your favor — it can tighten toward the market as price improves, but it never loosens, even if price pulls back afterward.",
          "The first tick after arming plants an initial protective stop at that distance behind the current price immediately — it doesn't wait for the position to be in profit first before offering any protection.",
        ],
      },
      {
        heading: "When it helps",
        paragraphs: [
          "Trailing stops suit a trending move where you don't have a specific take-profit target in mind and want to capture as much of the move as possible without babysitting the position — the stop does the exit-management work of gradually locking in more of the gain as price extends.",
        ],
      },
      {
        heading: "When it doesn't",
        paragraphs: [
          "In a choppy, range-bound market a trailing stop set too tight gets clipped repeatedly by normal noise before any real move develops. It's a trend tool, not a universal default — a fixed stop loss (or no stop, for a discretionarily-managed position) is often the better fit outside a clear trending environment.",
        ],
      },
    ],
  },
  {
    slug: "partial-close-explained",
    publishedAt: "2026-07-15",
    title: "Partial Position Closes: Taking Some Profit Without Exiting Entirely",
    description: "Close a portion of an open position at the current market price while the rest keeps running at the original entry.",
    readMinutes: 3,
    category: "Trading Terminal",
    sections: [
      {
        heading: "What it does",
        paragraphs: [
          "A partial close realizes profit or loss on part of a position's lot size immediately, while the remaining lots stay open at the exact same entry price and time as before — it's not a new position, just a smaller version of the original one.",
          "The terminal's Close modal defaults to the full lot size but includes quick 25%/50%/75%/100% buttons alongside a manual input, so scaling out of a position doesn't require calculating the exact remaining lot size by hand.",
        ],
      },
      {
        heading: "A common use case",
        paragraphs: [
          "Taking 50% off a position once it reaches a first profit milestone, then letting the remaining half run (often with a trailing stop applied to it) is a standard way to bank some of a trade's gain without fully capping the upside if the move continues.",
        ],
      },
      {
        heading: "What stays the same on the remainder",
        paragraphs: [
          "Stop loss, take profit, and trailing stop settings on the remaining lots are untouched by a partial close — only the lot size changes. If you want different risk management on the remainder, that's a separate Modify action.",
        ],
      },
    ],
  },
  {
    slug: "risk-adjusted-leaderboard-explained",
    publishedAt: "2026-07-15",
    title: "Why the Leaderboard Ranks By Drawdown, Not Just Return",
    description: "A raw-return leaderboard rewards the account that got lucky taking on the most risk. Here's the alternative ranking and the math behind it.",
    readMinutes: 3,
    category: "Platform",
    sections: [
      {
        heading: "The problem with ranking by return alone",
        paragraphs: [
          "Two funded accounts can post the identical +15% return with completely different risk profiles — one earned it through small, repeatable gains, the other by surviving a 40% drawdown along the way on an oversized position that eventually recovered. A pure-return leaderboard can't tell them apart, and ends up rewarding the riskier account exactly as much as the disciplined one.",
        ],
      },
      {
        heading: "The formula",
        paragraphs: [
          "The Risk-Adjusted leaderboard scores each account as return percent minus max drawdown percent, where max drawdown is the largest peak-to-trough equity decline anywhere in that account's history — not just its current position relative to its starting balance. Two accounts with the same return but different drawdown histories will rank differently here even though they'd tie on a pure-return board.",
        ],
      },
      {
        heading: "Both boards are shown, deliberately",
        paragraphs: [
          "The Leaderboard page shows both Highest Return and Risk-Adjusted as separate tabs rather than replacing one with the other — the point isn't to hide raw performance, it's to give a second, harder-to-game view alongside it.",
        ],
      },
    ],
  },
  {
    slug: "how-to-verify-a-funded-trader-certificate",
    publishedAt: "2026-07-15",
    title: "How to Verify a FundedNest Funded-Trader Certificate",
    description: "Every certificate carries a unique ID checkable against our server directly — here's what that actually protects against.",
    readMinutes: 2,
    category: "Platform",
    sections: [
      {
        heading: "The problem it solves",
        paragraphs: [
          "A certificate that's just an image can be edited in any photo tool — the account size, the name, the date, all of it. There's no way for a third party (a follower, an employer, another firm) to tell a real certificate from an edited one just by looking at it.",
        ],
      },
      {
        heading: "How verification works here",
        paragraphs: [
          "Each certificate is issued exactly once, the moment an account is funded, and gets a unique ID stored server-side. Anyone can visit fundednest.in/verify/[certificate ID] and get a direct answer computed from that record at request time — not from anything embedded in the certificate image itself, which is what makes it meaningful to check rather than just decorative.",
        ],
      },
      {
        heading: "What's shown, and what isn't",
        paragraphs: [
          "A verified lookup shows the trader's first name and last initial, account size, program type, profit split, and issue date — enough to confirm the certificate is real without exposing the trader's full identity, email, or live account balance to whoever's checking.",
        ],
      },
    ],
  },
];

export function getEducationArticle(slug: string): EducationArticle | undefined {
  return EDUCATION_ARTICLES.find((a) => a.slug === slug);
}

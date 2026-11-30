export const FAQ_ITEMS: { question: string; answer: string }[] = [
  {
    question: "How does the evaluation work?",
    answer:
      "Choose a challenge type (One Step, Two Step, or Instant Funding) and account size. Trade on our terminal while staying within the daily loss and total loss limits. Hit the profit target and minimum trading days to pass — there's no time limit and no consistency rule to manage.",
  },
  {
    question: "What happens when I pass a phase?",
    answer:
      "You receive a brand-new account for the next stage — fresh account number, fresh credentials (emailed to you), and a fresh balance at your full account size. Your passed account stays visible in your dashboard read-only, with its complete trade history preserved as your track record. Evaluation-phase profits are simulated qualification results and don't carry into the next stage's balance — payouts come from profit you make on the funded account itself.",
  },
  {
    question: "What do I need before requesting a payout?",
    answer:
      "A verified email address and a verified identity (upload an ID and proof of address under Verification in your dashboard; we review them by hand). On accounts bought from November 2026, a payout must also be at least $50, at least 14 days after your previous one, and meet the consistency rule.",
  },
  {
    question: "What is the profit split?",
    answer: "Funded traders keep up to 90% of the profits they generate, with the split percentage shown on each account's plan and dashboard.",
  },
  {
    question: "How fast are payouts processed?",
    answer: "Payout requests are typically reviewed and paid out within 24-48 hours once approved by our finance team.",
  },
  {
    question: "How do I actually receive a payout?",
    answer:
      "From your dashboard, request a payout with your bank account details or a crypto wallet address. Our team reviews the request and transfers the funds directly to you — there's no third-party payout processor in between.",
  },
  {
    question: "Is all of my profit available to withdraw?",
    answer:
      "5% of your account's starting balance stays in the account as a standing reserve at all times. Everything above that reserve — up to your profit split — is available to request as a payout, whenever you like.",
  },
  {
    question: "What happens if I breach a rule?",
    answer:
      "Breaching the daily loss or total loss limit ends the challenge or funded account. You can purchase a reset to restart the same account size. During an evaluation, Loss Protection bought in advance restarts the phase at its starting balance instead, once.",
  },
  {
    question: "Can I use an EA or algorithmic strategy?",
    answer: "Yes, EAs are allowed. Arbitrage, latency abuse, and tick manipulation are not — our rule engine actively monitors for these patterns.",
  },
  {
    question: "Is there a minimum number of trading days?",
    answer: "Yes, a minimum of 5 distinct trading days is required before an account can pass evaluation or request a payout (8 days for Instant Funding and Live accounts), regardless of how quickly the profit target is hit.",
  },
  {
    question: "What is the consistency rule?",
    answer:
      "There isn't one while you pass an evaluation — hit your profit target however you like. On accounts bought from November 2026, payouts carry one: no single profitable day may be more than 10% of the profit since your last payout, so a payout needs at least 10 profitable days. Instant Funding and Live accounts also apply the 10% rule to scaling. Accounts bought earlier keep the terms they were sold with.",
  },
  {
    question: "Can I hold trades over the weekend?",
    answer: "No — weekend holding is restricted on every published tier: forex and metals positions must be closed before the weekly market close. Any still open at 20:45 UTC on Friday are closed automatically at the market price. Crypto trades through the weekend and is unaffected. Only custom admin-provisioned rule sets can differ; your account's rule tracker always shows exactly what applies to you.",
  },
  {
    question: "Is there a minimum holding time for trades?",
    answer:
      "On accounts purchased from August 2026 onward, a position must stay open for at least 2 minutes before you can close it manually — the close button shows a live countdown until then. Your stop loss and take profit stay fully active during that window and can trigger at any time, and partial closes count against the same window. Accounts purchased before this rule keep the terms they were bought under.",
  },
  {
    question: "Can I hedge positions?",
    answer:
      "No — on accounts purchased from August 2026 onward, opposite-direction positions in the same symbol (a buy and a sell in EUR/USD at once, including via pending orders) are rejected with a clear message. Positions in different symbols are unaffected. Accounts purchased before this rule keep the terms they were bought under.",
  },
  {
    question: "What instruments can I trade?",
    answer:
      "31 instruments on live real-time pricing: 23 major and cross forex pairs, gold and silver (XAU/USD, XAG/USD), and six cryptocurrencies (BTC, ETH, SOL, XRP, ADA, LTC — all vs USD).",
  },
  {
    question: "What leverage do I get?",
    answer: "Forex pairs and metals trade at 1:100 leverage. Cryptocurrencies are capped at 1:2 leverage because of their volatility - the terminal shows the effective leverage and estimated margin for every order before you place it.",
  },
  {
    question: "Do I need to complete KYC to start trading?",
    answer:
      "No — you can register and start an evaluation immediately with just an email and password. We only ask for payout details (bank account or wallet address) at the point you actually request a withdrawal.",
  },
  {
    question: "What platform do I trade on?",
    answer:
      "A browser-based trading terminal built on TradingView's charting engine, with live order execution, a watchlist, positions panel, and full trade history — no download required, works on desktop or mobile browsers.",
  },
  {
    question: "Is the price data real?",
    answer:
      "Yes. Charts and order execution are both driven by the same live market data feed — the price you see is the price your order fills at, with realistic simulated latency.",
  },
  {
    question: "Can I run multiple accounts at once?",
    answer:
      "Yes, you can hold multiple challenge and funded accounts simultaneously. Our fraud engine does monitor for correlated or copy-traded accounts used to bypass risk limits.",
  },
  {
    question: "What is the scaling program?",
    answer:
      "Funded accounts that stay consistently profitable over time become eligible to scale up their capital allocation, growing beyond your original account size without buying a new challenge.",
  },
  {
    question: "Can I get a refund on my challenge fee?",
    answer:
      "No — all purchases are final. Challenge fees and add-ons pay for immediate access to the evaluation environment, so they are non-refundable from the moment payment completes. The only exception is a duplicate or erroneous charge for the same purchase. See our No-Refund Policy for details.",
  },
  {
    question: "What happens to my funded account after a payout?",
    answer:
      "Your account stays active and funded after a payout — the balance simply resets down to reflect the reserve plus any unwithdrawn profit, and you keep trading toward your next payout.",
  },
  {
    question: "Is my account monitored for fraud?",
    answer:
      "Yes. Every account is screened for VPN/proxy use, device and IP correlation across accounts, and execution patterns like latency arbitrage or tick manipulation — this keeps the evaluation fair for everyone.",
  },
  {
    question: "How do I contact support?",
    answer: "Use the contact form on our Support page, or reach out via the in-dashboard support ticket system once you're logged in.",
  },
];

/**
 * Strict broker-symbol resolution.
 *
 * A wrong resolution is one of the most dangerous failures in the platform:
 * it does not error, it silently quotes a DIFFERENT market as if it were the
 * one the trader opened a position on. Every rule below exists to make that
 * impossible rather than merely unlikely.
 *
 * Resolution order, highest confidence first:
 *   1. Exact broker symbol
 *   2. Explicit verified alias (human-reviewed configuration)
 *   3. Verified suffix normalization (allowlisted broker contract classes)
 *   4. Reject
 *
 * There is deliberately no nearest-string matching, no contains(), no
 * arbitrary prefix matching, and no fuzzy scoring. Ambiguity FAILS CLOSED:
 * if more than one candidate survives and no explicit alias disambiguates,
 * nothing is returned and the symbol simply does not trade on that provider.
 */

export type ResolutionMethod = 'EXACT' | 'ALIAS' | 'VERIFIED_SUFFIX';

export type ResolutionOutcome =
  | { resolved: true; brokerSymbol: string; method: ResolutionMethod }
  | { resolved: false; reason: 'NOT_OFFERED' | 'AMBIGUOUS'; candidates?: string[] };

/**
 * Broker contract-class suffixes we have actually verified denote the SAME
 * instrument rather than a different one. Adding to this list is a
 * deliberate, reviewable act - it is the only thing standing between
 * "EURUSD.sml is EURUSD" (true) and "EURUSDT is EURUSD" (catastrophically
 * false).
 *
 * Note every entry begins with a separator: that requirement alone is what
 * stops EURUSD capturing EURUSDT, or BTCUSD capturing BTCUSDT, since those
 * differ by an appended letter rather than a delimited suffix.
 */
export const VERIFIED_SUFFIXES = [
  '.sml', // OANDA Global Markets small/mini contract class (verified 2026-08-16 against live catalogue)
  '.m',
  '.mini',
  '.pro',
  '.raw',
  '.ecn',
  '.stp',
  '.std',
  '.c',
  '.i',
  '.r',
  '_i',
  '_m',
  '-raw',
] as const;

/**
 * Explicit, human-reviewed equivalences for instruments whose broker name
 * is not our name plus a suffix. Intentionally empty until a specific
 * broker actually requires an entry - an alias is an assertion that two
 * differently-named instruments are the same market, which must never be
 * guessed. Populate per-broker after verifying contract specs match.
 */
export const VERIFIED_ALIASES: Record<string, readonly string[]> = {};

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Resolves one of our canonical symbols to the name a specific broker
 * quotes it under. Returns a structured outcome rather than a bare string so
 * callers can log WHY a symbol is unavailable and distinguish "this broker
 * doesn't offer it" from "we refused to guess between several candidates".
 */
export function resolveSymbol(
  ourSymbol: string,
  brokerSymbols: readonly string[],
  aliases: Record<string, readonly string[]> = VERIFIED_ALIASES,
): ResolutionOutcome {
  // 1. Exact match always wins and can never be ambiguous.
  if (brokerSymbols.includes(ourSymbol)) {
    return { resolved: true, brokerSymbol: ourSymbol, method: 'EXACT' };
  }

  // 2. Explicit alias - reviewed configuration outranks any pattern rule.
  const configured = aliases[ourSymbol];
  if (configured) {
    const hit = configured.find((candidate) => brokerSymbols.includes(candidate));
    if (hit) return { resolved: true, brokerSymbol: hit, method: 'ALIAS' };
  }

  // 3. Verified suffix normalization, anchored to the FULL stem so a symbol
  //    can only ever match itself plus an allowlisted contract-class suffix.
  const stem = escapeRegExp(ourSymbol);
  const suffixPattern = VERIFIED_SUFFIXES.map((s) => escapeRegExp(s)).join('|');
  const anchored = new RegExp(`^${stem}(?:${suffixPattern})$`, 'i');
  const candidates = brokerSymbols.filter((b) => anchored.test(b));

  if (candidates.length === 1) {
    return { resolved: true, brokerSymbol: candidates[0], method: 'VERIFIED_SUFFIX' };
  }

  // 4. Fail closed. Several verified contract classes of the same instrument
  //    is a legitimate broker configuration, but choosing between them is a
  //    commercial decision (spreads and commissions differ per class), not
  //    something this resolver may decide silently.
  if (candidates.length > 1) {
    return { resolved: false, reason: 'AMBIGUOUS', candidates: [...candidates].sort() };
  }

  return { resolved: false, reason: 'NOT_OFFERED' };
}

export interface SymbolMap {
  toBroker: Map<string, string>;
  toOurs: Map<string, string>;
  unresolved: { symbol: string; reason: 'NOT_OFFERED' | 'AMBIGUOUS'; candidates?: string[] }[];
  methods: Map<string, ResolutionMethod>;
}

/** Builds the bidirectional map used for subscribing and for translating incoming ticks back to canonical names. */
export function buildSymbolMap(
  ourSymbols: readonly string[],
  brokerSymbols: readonly string[],
  aliases: Record<string, readonly string[]> = VERIFIED_ALIASES,
): SymbolMap {
  const map: SymbolMap = { toBroker: new Map(), toOurs: new Map(), unresolved: [], methods: new Map() };

  for (const ours of ourSymbols) {
    const outcome = resolveSymbol(ours, brokerSymbols, aliases);
    if (!outcome.resolved) {
      map.unresolved.push({ symbol: ours, reason: outcome.reason, candidates: outcome.candidates });
      continue;
    }
    map.toBroker.set(ours, outcome.brokerSymbol);
    map.toOurs.set(outcome.brokerSymbol, ours);
    map.methods.set(ours, outcome.method);
  }

  return map;
}

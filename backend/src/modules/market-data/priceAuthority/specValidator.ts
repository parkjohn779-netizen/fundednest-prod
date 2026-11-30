import { getSymbolSpec } from '../symbols';

/** Broker instrument metadata. Fields a broker omits are simply not asserted rather than assumed. */
export interface BrokerSpec {
  symbol: string;
  contractSize?: number;
  digits?: number;
  tickSize?: number;
  tickValue?: number;
  minVolume?: number;
  maxVolume?: number;
  volumeStep?: number;
  baseCurrency?: string;
  quoteCurrency?: string;
  executionMode?: string;
  swapLong?: number;
  swapShort?: number;
  marginRate?: number;
}

export type FieldSeverity = 'MATCH' | 'PLATFORM_OVERRIDE' | 'WARNING' | 'HIGH' | 'CRITICAL';

export type Compatibility = 'COMPATIBLE' | 'COMPATIBLE_WITH_PLATFORM_OVERRIDE' | 'WARNING' | 'EXECUTION_BLOCKED';

export interface SpecCheck {
  field: string;
  ours: unknown;
  broker: unknown;
  severity: FieldSeverity;
  note: string;
}

export interface SpecValidationResult {
  symbol: string;
  brokerSymbol: string;
  compatibility: Compatibility;
  checks: SpecCheck[];
  blocksExecution: boolean;
}

/**
 * Compares broker instrument metadata against our own product model.
 *
 * The governing distinction, which decides every severity below: we consume
 * this broker as a PRICE SOURCE, not as an execution venue. No customer
 * order is ever routed to it. Therefore:
 *
 *  - Fields that change how we INTERPRET a price are financially critical,
 *    because misreading them misprices real customer PnL while the numbers
 *    still look entirely plausible.
 *  - Fields that are the broker's own EXECUTION constraints (volume bounds,
 *    step, margin, swap) do not bind our engine at all. Our published rules
 *    govern those deliberately, so a difference is a platform override, not
 *    a defect - UNLESS it is so large that it implies the instrument is not
 *    the contract we think it is, which is a genuine integrity signal.
 *
 * Broker specifications are never blindly copied into customer rules.
 */
export function validateBrokerSpec(ourSymbol: string, brokerSymbol: string, broker: BrokerSpec): SpecValidationResult {
  const checks: SpecCheck[] = [];

  let ours;
  try {
    ours = getSymbolSpec(ourSymbol);
  } catch {
    return {
      symbol: ourSymbol,
      brokerSymbol,
      compatibility: 'EXECUTION_BLOCKED',
      checks: [{ field: 'symbol', ours: null, broker: brokerSymbol, severity: 'CRITICAL', note: 'no internal spec exists for this symbol - we could not price it' }],
      blocksExecution: true,
    };
  }

  // --- CRITICAL: price interpretation ---

  if (broker.contractSize !== undefined) {
    const match = broker.contractSize === ours.contractSize;
    checks.push({
      field: 'contractSize',
      ours: ours.contractSize,
      broker: broker.contractSize,
      severity: match ? 'MATCH' : 'CRITICAL',
      note: match
        ? 'units per lot agree'
        : 'contract size multiplies every PnL calculation - a mismatch misprices every trade on this symbol while prices still look plausible',
    });
  }

  if (broker.digits !== undefined) {
    // Price precision is used for normalization and display. A broker
    // quoting FEWER digits than we expect means prices arrive rounded, so
    // our stated precision would be fictional.
    const match = broker.digits === ours.priceDecimals;
    const brokerCoarser = broker.digits < ours.priceDecimals;
    checks.push({
      field: 'digits',
      ours: ours.priceDecimals,
      broker: broker.digits,
      severity: match ? 'MATCH' : brokerCoarser ? 'CRITICAL' : 'WARNING',
      note: match
        ? 'price precision agrees'
        : brokerCoarser
          ? 'broker publishes fewer decimals than we normalize to - our displayed precision would be fictional and sub-tick SL/TP levels unreachable'
          : 'broker publishes more decimals than we display; we round for presentation only',
    });
  }

  if (broker.quoteCurrency !== undefined && broker.quoteCurrency !== '') {
    // The quote currency drives conversion to USD for PnL. Getting this
    // wrong is a silent multi-x error on cross pairs. Compared only when the
    // broker actually publishes it, since many leave it blank or non-ISO.
    const impliedQuote = ourSymbol.slice(3, 6);
    const match = broker.quoteCurrency.toUpperCase() === impliedQuote.toUpperCase();
    checks.push({
      field: 'quoteCurrency',
      ours: impliedQuote,
      broker: broker.quoteCurrency,
      severity: match ? 'MATCH' : 'CRITICAL',
      note: match
        ? 'quote currency agrees with our symbol convention'
        : 'quote currency drives USD conversion for PnL - a mismatch means this instrument is denominated differently than we assume',
    });
  }

  if (broker.baseCurrency !== undefined && broker.baseCurrency !== '') {
    const impliedBase = ourSymbol.slice(0, 3);
    const match = broker.baseCurrency.toUpperCase() === impliedBase.toUpperCase();
    checks.push({
      field: 'baseCurrency',
      ours: impliedBase,
      broker: broker.baseCurrency,
      severity: match ? 'MATCH' : 'CRITICAL',
      note: match ? 'base currency agrees' : 'base currency differs - this is likely a different instrument than we believe',
    });
  }

  if (broker.tickSize !== undefined && broker.tickSize > 0) {
    // Coarser-than-our-pip quantisation means we would claim price
    // granularity the source cannot express.
    const coarser = broker.tickSize > ours.pipSize + 1e-12;
    checks.push({
      field: 'tickSize',
      ours: ours.pipSize,
      broker: broker.tickSize,
      severity: coarser ? 'CRITICAL' : 'MATCH',
      note: coarser
        ? 'broker quantises prices more coarsely than our pip size - price movement we depend on would be invisible in the feed'
        : 'broker tick size is at least as fine as our pip size',
    });
  }

  if (broker.tickValue !== undefined && broker.tickValue > 0 && broker.contractSize !== undefined) {
    // We derive pip value ourselves from contract size and conversion rate;
    // we never consume broker tickValue. It is checked purely as
    // corroboration that our contract-size interpretation is right.
    const impliedOurs = ours.pipSize * ours.contractSize;
    const ratio = broker.tickValue / impliedOurs;
    const consistent = ratio > 0.5 && ratio < 2;
    checks.push({
      field: 'tickValue',
      ours: impliedOurs,
      broker: broker.tickValue,
      severity: consistent ? 'MATCH' : 'CRITICAL',
      note: consistent
        ? 'broker tick value corroborates our contract-size interpretation'
        : 'broker tick value is inconsistent with our contract size - one of the two interpretations of this instrument is wrong',
    });
  }

  // --- Broker execution constraints: do not bind our engine ---

  if (broker.volumeStep !== undefined) {
    // Our platform enforces a 0.01 lot step (orderValidation.util). A
    // broker step FINER than ours is harmless. Coarser than ours would only
    // matter if we routed orders there, which we never do - but it does
    // suggest a different contract convention, so it is worth surfacing.
    const brokerCoarser = broker.volumeStep > 0.01 + 1e-9;
    checks.push({
      field: 'volumeStep',
      ours: 0.01,
      broker: broker.volumeStep,
      severity: brokerCoarser ? 'HIGH' : 'PLATFORM_OVERRIDE',
      note: brokerCoarser
        ? 'broker lot step is coarser than our published 0.01 step - suggests a different contract convention for this instrument'
        : 'our published 0.01 lot step governs; broker step does not bind a price-only integration',
    });
  }

  if (broker.minVolume !== undefined) {
    // If the broker cannot represent a position as small as our minimum lot,
    // the instrument is very likely a different contract size than we think.
    const incompatible = broker.minVolume > 0.01 + 1e-9;
    checks.push({
      field: 'minVolume',
      ours: 0.01,
      broker: broker.minVolume,
      severity: incompatible ? 'HIGH' : 'PLATFORM_OVERRIDE',
      note: incompatible
        ? 'broker minimum volume exceeds our minimum lot - the instrument may represent a different contract than we assume'
        : 'our minimum lot is representable on the broker; our published rules govern',
    });
  }

  if (broker.maxVolume !== undefined) {
    // Our own per-account maxLotSize is a deliberately stricter product
    // rule. A broker allowing more is expected and is never a defect.
    checks.push({
      field: 'maxVolume',
      ours: 'per-account ruleSet.maxLotSize (deliberately stricter)',
      broker: broker.maxVolume,
      severity: 'PLATFORM_OVERRIDE',
      note: 'our per-account max lot is intentionally stricter than any broker ceiling and is what we enforce',
    });
  }

  if (broker.swapLong !== undefined || broker.swapShort !== undefined) {
    checks.push({
      field: 'swap',
      ours: 'platform swap model (swap.util)',
      broker: `${broker.swapLong ?? '—'}/${broker.swapShort ?? '—'}`,
      severity: 'PLATFORM_OVERRIDE',
      note: 'we charge our own published swap, not the broker schedule',
    });
  }

  if (broker.marginRate !== undefined) {
    checks.push({
      field: 'marginRate',
      ours: 'platform leverage model (account leverage + symbol maxLeverage)',
      broker: broker.marginRate,
      severity: 'PLATFORM_OVERRIDE',
      note: 'our published leverage model governs margin; broker margin metadata is informational',
    });
  }

  const has = (s: FieldSeverity) => checks.some((c) => c.severity === s);
  const blocksExecution = has('CRITICAL') || has('HIGH');
  const compatibility: Compatibility = has('CRITICAL')
    ? 'EXECUTION_BLOCKED'
    : has('HIGH')
      ? 'EXECUTION_BLOCKED'
      : has('WARNING')
        ? 'WARNING'
        : has('PLATFORM_OVERRIDE')
          ? 'COMPATIBLE_WITH_PLATFORM_OVERRIDE'
          : 'COMPATIBLE';

  return { symbol: ourSymbol, brokerSymbol, compatibility, checks, blocksExecution };
}

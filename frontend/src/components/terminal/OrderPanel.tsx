"use client";

import { useRef, useState } from "react";
import { Input, Label, Select } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Badge } from "@/components/ui/Badge";
import { api, ApiError } from "@/lib/api";
import { formatPrice } from "@/lib/priceFormat";
import { stopLossTakeProfitError } from "@/lib/orderValidation";
import { quoteCurrencyToUsdRate } from "@/lib/quoteConversion";
import { Quote } from "@/hooks/useQuotes";
import { toast } from "@/store/toastStore";
import { TradingAccount } from "@/lib/types";
import { isAccountBlocked } from "@/lib/accountStatus";
import { sanitizeDecimal, sanitizeInteger } from "@/lib/numericInput";

interface OrderPanelSymbolSpec {
  pipSize: number;
  contractSize: number;
  priceDecimals: number;
  maxLeverage?: number;
}

interface OrderPanelProps {
  accountId: string;
  symbol: string;
  quote?: Quote;
  quotes: Record<string, Quote>;
  maxLotSize: number;
  accountLeverage: number;
  symbolSpec?: OrderPanelSymbolSpec;
  /** True when the active symbol's quote hasn't ticked within its freshness window (frontend/src/lib/quoteFreshness.ts) - surfaces feed health to the trader instead of silently showing a possibly-frozen price as if it were live. */
  quoteStale?: boolean;
  accountStatus: TradingAccount["status"];
  blockReason?: string;
  onOrderPlaced: () => void;
}

export function OrderPanel({
  accountId,
  symbol,
  quote,
  quotes,
  maxLotSize,
  accountLeverage,
  symbolSpec,
  quoteStale,
  accountStatus,
  blockReason,
  onOrderPlaced,
}: OrderPanelProps) {
  const [orderType, setOrderType] = useState<"market" | "limit" | "stop">("market");
  const [lotSize, setLotSize] = useState("0.1");
  const [requestedPrice, setRequestedPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [trailingStopPips, setTrailingStopPips] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [submitting, setSubmitting] = useState<"buy" | "sell" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pendingOrderIdRef = useRef<string | null>(null);
  const priceDecimals = symbolSpec?.priceDecimals;

  // Reference price for pre-submit estimates - the mid-price for a market
  // order (buy/sell aren't chosen yet at this point, so the true ask/bid
  // fill price isn't known until the trader clicks a side; mid is off by
  // half the spread at most, fine for an estimate) or the trigger price for
  // a pending order.
  const referencePrice = orderType === "market" ? (quote ? (quote.bid + quote.ask) / 2 : undefined) : requestedPrice ? Number(requestedPrice) : undefined;
  const lotSizeNum = Number(lotSize);
  const rate = symbolSpec ? quoteCurrencyToUsdRate(symbol, quotes) : undefined;
  const pipValuePerLot = symbolSpec && rate !== undefined ? symbolSpec.pipSize * symbolSpec.contractSize * rate : undefined;
  const pipValueForOrder = pipValuePerLot !== undefined && Number.isFinite(lotSizeNum) ? pipValuePerLot * lotSizeNum : undefined;
  const effectiveLeverage = symbolSpec ? Math.min(accountLeverage, symbolSpec.maxLeverage ?? Number.POSITIVE_INFINITY) : undefined;
  // `* rate` converts the quote-currency notional to USD, mirroring the
  // backend's computeMarginRequired - without it a JPY-quote pair's margin
  // displayed ~160x too large (price * contractSize is yen, not dollars).
  const marginRequired =
    symbolSpec && referencePrice !== undefined && effectiveLeverage !== undefined && rate !== undefined && Number.isFinite(lotSizeNum)
      ? (referencePrice * symbolSpec.contractSize * lotSizeNum * rate) / effectiveLeverage
      : undefined;

  function pipsAway(target: string): number | null {
    if (!symbolSpec || referencePrice === undefined || !target) return null;
    const value = Number(target);
    if (!Number.isFinite(value)) return null;
    return Math.abs(referencePrice - value) / symbolSpec.pipSize;
  }

  const slPips = pipsAway(stopLoss);
  const tpPips = pipsAway(takeProfit);

  if (isAccountBlocked(accountStatus)) {
    const isPassed = accountStatus === "passed";
    return (
      <div className="space-y-3 p-4">
        <p className={`text-sm font-semibold capitalize ${isPassed ? "text-success" : "text-danger"}`}>
          {isPassed ? "Evaluation passed" : `Account ${accountStatus}`}
        </p>
        <p className="text-sm text-muted">{blockReason ?? "Trading is disabled on this account."}</p>
        {!isPassed && (
          <p className="text-xs text-muted-2">
            Only an admin can restore this account.{" "}
            <a className="underline" href="mailto:support@fundednest.in">
              Contact Support
            </a>
            .
          </p>
        )}
      </div>
    );
  }

  async function placeOrder(side: "buy" | "sell") {
    setError(null);
    // A fresh id per genuinely new submit, but the SAME id if this call
    // somehow re-enters while a request for this exact click is already in
    // flight (the button is disabled while submitting, so this is a second
    // layer of defense - e.g. a slow network causing the disabled state to
    // not have visually applied yet) - the server treats a repeat of the
    // same id as the same order, not a second one.
    if (!pendingOrderIdRef.current) pendingOrderIdRef.current = crypto.randomUUID();
    const clientOrderId = pendingOrderIdRef.current;

    const sl = stopLoss ? Number(stopLoss) : undefined;
    const tp = takeProfit ? Number(takeProfit) : undefined;
    if (sl !== undefined || tp !== undefined) {
      // Same fill convention the server actually uses: a market buy fills
      // at ask, a market sell at bid; a pending limit/stop fills at its own
      // trigger price. Matching this exactly is what makes the client-side
      // check meaningful instead of just a guess that might disagree with
      // the server's own rejection.
      const validationReferencePrice =
        orderType === "market" ? (quote ? (side === "buy" ? quote.ask : quote.bid) : undefined) : requestedPrice ? Number(requestedPrice) : undefined;
      if (validationReferencePrice !== undefined) {
        const validationError = stopLossTakeProfitError(side, validationReferencePrice, sl, tp);
        if (validationError) {
          setError(validationError);
          return;
        }
      }
    }

    let expiresAtIso: string | undefined;
    if (orderType !== "market" && expiresAt) {
      const parsed = new Date(expiresAt);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now()) {
        setError("Expiry must be a valid time in the future");
        return;
      }
      expiresAtIso = parsed.toISOString();
    }

    setSubmitting(side);
    try {
      await api.post("/trading/orders", {
        tradingAccountId: accountId,
        symbol,
        side,
        orderType,
        lotSize: Number(lotSize),
        requestedPrice: orderType !== "market" ? Number(requestedPrice) : undefined,
        stopLoss: stopLoss ? Number(stopLoss) : undefined,
        takeProfit: takeProfit ? Number(takeProfit) : undefined,
        trailingStopPips: trailingStopPips ? Number(trailingStopPips) : undefined,
        expiresAt: expiresAtIso,
        clientOrderId,
      });
      toast.success(`${side === "buy" ? "Buy" : "Sell"} order placed`, `${lotSize} lots of ${symbol}`);
      setExpiresAt("");
      onOrderPlaced();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Order failed");
    } finally {
      setSubmitting(null);
      pendingOrderIdRef.current = null;
    }
  }

  return (
    <div className="space-y-4 p-4">
      {quoteStale && (
        <Badge tone="warning" className="w-fit normal-case">
          Price feed delayed - not live
        </Badge>
      )}
      <div className="grid grid-cols-2 gap-3 rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3 text-center">
        <div>
          <p className="text-[10px] uppercase text-muted-2">Bid</p>
          <p className="font-mono text-sm font-semibold text-danger">{quote ? formatPrice(symbol, quote.bid, undefined, priceDecimals) : "--"}</p>
        </div>
        <div>
          <p className="text-[10px] uppercase text-muted-2">Ask</p>
          <p className="font-mono text-sm font-semibold text-success">{quote ? formatPrice(symbol, quote.ask, undefined, priceDecimals) : "--"}</p>
        </div>
      </div>

      <div>
        <Label htmlFor="orderType">Order Type</Label>
        <Select id="orderType" value={orderType} onChange={(e) => setOrderType(e.target.value as typeof orderType)}>
          <option value="market">Market</option>
          <option value="limit">Limit</option>
          <option value="stop">Stop</option>
        </Select>
      </div>

      <div>
        <Label htmlFor="lotSize">Lot Size (max {maxLotSize})</Label>
        <Input id="lotSize" type="text" inputMode="decimal" value={lotSize} onChange={(e) => setLotSize(sanitizeDecimal(e.target.value))} />
      </div>

      {orderType !== "market" && (
        <div>
          <Label htmlFor="requestedPrice">Trigger Price</Label>
          <Input id="requestedPrice" type="text" inputMode="decimal" value={requestedPrice} onChange={(e) => setRequestedPrice(sanitizeDecimal(e.target.value))} />
        </div>
      )}

      {orderType !== "market" && (
        <div>
          <Label htmlFor="expiresAt">Good Till (optional)</Label>
          <Input id="expiresAt" type="datetime-local" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          <p className="mt-1 text-[10px] text-muted-2">Leave blank for Good Till Cancelled - the order stays pending until filled or cancelled.</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label htmlFor="stopLoss">Stop Loss</Label>
          <Input id="stopLoss" type="text" inputMode="decimal" value={stopLoss} onChange={(e) => setStopLoss(sanitizeDecimal(e.target.value))} />
          {slPips !== null && <p className="mt-1 text-[10px] text-muted-2">~{slPips.toFixed(1)} pips away</p>}
        </div>
        <div>
          <Label htmlFor="takeProfit">Take Profit</Label>
          <Input id="takeProfit" type="text" inputMode="decimal" value={takeProfit} onChange={(e) => setTakeProfit(sanitizeDecimal(e.target.value))} />
          {tpPips !== null && <p className="mt-1 text-[10px] text-muted-2">~{tpPips.toFixed(1)} pips away</p>}
        </div>
      </div>

      <div>
        <Label htmlFor="trailingStopPips">Trailing Stop (pips)</Label>
        <Input
          id="trailingStopPips"
          type="text"
          inputMode="numeric"
          value={trailingStopPips}
          onChange={(e) => setTrailingStopPips(sanitizeInteger(e.target.value))}
          placeholder="Off"
        />
      </div>

      {(pipValueForOrder !== undefined || marginRequired !== undefined) && (
        <div className="space-y-1 rounded-[var(--radius)] border border-surface-border bg-surface-2 p-3 text-xs">
          {pipValueForOrder !== undefined && (
            <div className="flex justify-between">
              <span className="text-muted-2">Value per pip ({lotSize || 0} lots)</span>
              <span className="font-mono tabular-nums">${pipValueForOrder.toFixed(2)}</span>
            </div>
          )}
          {marginRequired !== undefined && (
            <div className="flex justify-between">
              <span className="text-muted-2">Est. margin required</span>
              <span className="font-mono tabular-nums">${marginRequired.toFixed(2)}</span>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs text-danger">{error}</p>}

      <div className="grid grid-cols-2 gap-3">
        <Button variant="danger" disabled={submitting !== null} onClick={() => placeOrder("sell")}>
          {submitting === "sell" ? "..." : "Sell"}
        </Button>
        <Button disabled={submitting !== null} onClick={() => placeOrder("buy")}>
          {submitting === "buy" ? "..." : "Buy"}
        </Button>
      </div>
    </div>
  );
}

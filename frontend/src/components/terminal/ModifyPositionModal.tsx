"use client";

import { useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Position } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { stopLossTakeProfitError } from "@/lib/orderValidation";
import { Quote } from "@/hooks/useQuotes";
import { sanitizeDecimal, sanitizeInteger } from "@/lib/numericInput";

export function ModifyPositionModal({ position, quote, onClose }: { position: Position | null; quote?: Quote; onClose: () => void }) {
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [trailingStopPips, setTrailingStopPips] = useState("");
  const [triggerPrice, setTriggerPrice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);

  const isPending = position?.status === "pending";

  if (position && position._id !== openedFor) {
    // Reset the form to the position's current values whenever a different
    // position is opened, without needing a useEffect + extra render.
    setOpenedFor(position._id);
    setStopLoss(position.stopLoss?.toString() ?? "");
    setTakeProfit(position.takeProfit?.toString() ?? "");
    setTrailingStopPips(position.trailingStopPips?.toString() ?? "");
    setTriggerPrice(position.requestedPrice?.toString() ?? "");
    setError(null);
  }
  if (!position && openedFor !== null) {
    // Clearing the marker on close makes REOPENING the same position
    // re-sync the form from its then-current values - without this, a
    // second open shows whatever was in the fields when the modal closed,
    // even if the server's values changed in between (e.g. a trailing
    // stop moving the stop loss).
    setOpenedFor(null);
  }

  async function onSubmit() {
    if (!position) return;
    setError(null);

    const newTrigger = isPending && triggerPrice ? Number(triggerPrice) : undefined;
    if (isPending) {
      // The trigger field is pre-filled from the order itself, so an empty
      // or non-positive value here is always a typo, never "clear it" - a
      // pending order without a trigger price is meaningless.
      if (newTrigger === undefined || !Number.isFinite(newTrigger) || newTrigger <= 0) {
        setError("Enter a valid trigger price");
        return;
      }
    }

    const sl = stopLoss ? Number(stopLoss) : undefined;
    const tp = takeProfit ? Number(takeProfit) : undefined;
    const trailing = trailingStopPips ? Number(trailingStopPips) : undefined;
    // A lone "." (or similar residue) parses to NaN, which would serialize
    // to null in the request body and silently CLEAR the field instead of
    // erroring - catch it here as the typo it is.
    if ((sl !== undefined && !(sl > 0)) || (tp !== undefined && !(tp > 0)) || (trailing !== undefined && !(trailing > 0))) {
      setError("Enter valid numeric values");
      return;
    }
    if (sl !== undefined || tp !== undefined) {
      // Pending orders validate against their (possibly just-edited)
      // trigger price; open positions validate against the same side of
      // the live quote positionMonitor's SL/TP hit-check itself uses (bid
      // for a buy's exit, ask for a sell's) - matching the server's
      // modifyPosition exactly so this check agrees with what it would
      // actually reject.
      const referencePrice =
        isPending ? newTrigger ?? position.requestedPrice : quote ? (position.side === "buy" ? quote.bid : quote.ask) : undefined;
      if (referencePrice !== undefined) {
        const validationError = stopLossTakeProfitError(position.side, referencePrice, sl, tp);
        if (validationError) {
          setError(validationError);
          return;
        }
      }
    }

    // Only fields that actually CHANGED from the position's current values
    // are sent - a field is omitted entirely (server: leave unchanged)
    // unless the trader edited it, and null (server: clear) is sent only
    // when a previously-set value was explicitly emptied. Sending
    // everything unconditionally is how a production trader lost their
    // take profit: the old number inputs swallowed their typing, left the
    // fields blank, and the blanket submit turned those blanks into
    // "clear all three fields".
    const body: Record<string, unknown> = {};
    if (sl !== position.stopLoss) body.stopLoss = sl ?? null;
    if (tp !== position.takeProfit) body.takeProfit = tp ?? null;
    if (trailing !== position.trailingStopPips) body.trailingStopPips = trailing ?? null;
    // The server rejects trigger changes on open positions, and an
    // unchanged value shouldn't trip the server's filled-mid-modify
    // conflict path for a no-op.
    if (isPending && newTrigger !== undefined && newTrigger !== position.requestedPrice) body.requestedPrice = newTrigger;

    if (Object.keys(body).length === 0) {
      onClose();
      return;
    }

    setSubmitting(true);
    try {
      await api.patch(`/trading/positions/${position._id}`, body);
      toast.success(isPending ? "Order updated" : "Position updated");
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update position");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={position !== null} onClose={onClose} title={position ? `Modify ${position.symbol} · ${position.side.toUpperCase()} ${position.lotSize}` : ""}>
      <div className="space-y-4">
        {isPending && (
          <div>
            <Label htmlFor="modTriggerPrice">Trigger Price</Label>
            <Input
              id="modTriggerPrice"
              type="text"
              inputMode="decimal"
              value={triggerPrice}
              onChange={(e) => setTriggerPrice(sanitizeDecimal(e.target.value))}
            />
            <p className="mt-1 text-xs text-muted-2">The pending order fills when the market reaches this price.</p>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label htmlFor="modStopLoss">Stop Loss</Label>
            <Input id="modStopLoss" type="text" inputMode="decimal" value={stopLoss} onChange={(e) => setStopLoss(sanitizeDecimal(e.target.value))} placeholder="Not set" />
          </div>
          <div>
            <Label htmlFor="modTakeProfit">Take Profit</Label>
            <Input id="modTakeProfit" type="text" inputMode="decimal" value={takeProfit} onChange={(e) => setTakeProfit(sanitizeDecimal(e.target.value))} placeholder="Not set" />
          </div>
        </div>

        <div>
          <Label htmlFor="modTrailing">Trailing Stop (pips)</Label>
          <Input
            id="modTrailing"
            type="text"
            inputMode="numeric"
            value={trailingStopPips}
            onChange={(e) => setTrailingStopPips(sanitizeInteger(e.target.value))}
            placeholder="Off"
          />
          <p className="mt-1 text-xs text-muted-2">
            When set, Stop Loss automatically trails behind the market by this many pips as price moves in your favor - it only ever
            tightens, never loosens.
          </p>
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={onSubmit} disabled={submitting}>
            {submitting ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

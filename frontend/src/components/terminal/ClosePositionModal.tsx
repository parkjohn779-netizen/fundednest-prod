"use client";

import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/Modal";
import { Input, Label } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { Position } from "@/lib/types";
import { api, ApiError } from "@/lib/api";
import { toast } from "@/store/toastStore";
import { cn } from "@/lib/cn";
import { sanitizeDecimal } from "@/lib/numericInput";

const QUICK_FRACTIONS = [0.25, 0.5, 0.75, 1] as const;

/** Seconds until this position may be closed manually under the account's minimum-holding rule; 0 when closable now (or when the account has no such rule). */
function holdSecondsRemaining(position: Position | null, minimumHoldingSeconds: number | undefined, nowMs: number): number {
  if (!position || !minimumHoldingSeconds || !position.openedAt) return 0;
  const remainingMs = new Date(position.openedAt).getTime() + minimumHoldingSeconds * 1000 - nowMs;
  return remainingMs > 0 ? Math.ceil(remainingMs / 1000) : 0;
}

export function ClosePositionModal({
  position,
  minimumHoldingSeconds,
  onClose,
}: {
  position: Position | null;
  minimumHoldingSeconds?: number;
  onClose: () => void;
}) {
  const [lotSize, setLotSize] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  if (position && position._id !== openedFor) {
    setOpenedFor(position._id);
    setLotSize(position.lotSize.toString());
    setError(null);
  }
  if (!position && openedFor !== null) {
    setOpenedFor(null);
  }

  const secondsRemaining = holdSecondsRemaining(position, minimumHoldingSeconds, nowMs);

  // Tick the countdown once per second while the hold window is active -
  // display only; the backend's PositionExitPolicy is what actually
  // enforces the rule, so a manipulated timer changes nothing but pixels.
  useEffect(() => {
    if (!position || secondsRemaining <= 0) return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [position, secondsRemaining > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  async function onSubmit() {
    if (!position) return;
    const parsed = Number(lotSize);
    if (!(parsed > 0) || parsed > position.lotSize) {
      setError(`Enter a lot size between 0 and ${position.lotSize}`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/trading/positions/${position._id}/close`, { lotSize: parsed });
      toast.success(parsed < position.lotSize ? "Position partially closed" : "Position closed");
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to close position");
    } finally {
      setSubmitting(false);
    }
  }

  const isFull = position !== null && Number(lotSize) >= position.lotSize;

  return (
    <Modal open={position !== null} onClose={onClose} title={position ? `Close ${position.symbol} · ${position.side.toUpperCase()} ${position.lotSize}` : ""}>
      <div className="space-y-4">
        {secondsRemaining > 0 && (
          <div className="rounded-[var(--radius)] border border-warning/30 bg-warning/5 px-3.5 py-2.5 text-sm">
            <p className="font-semibold text-foreground">Minimum holding period active</p>
            <p className="mt-1 text-muted">
              This account requires positions to stay open for at least {minimumHoldingSeconds} seconds. You can close
              this position in <span className="font-mono font-semibold text-foreground">{secondsRemaining}s</span>. Your
              stop loss and take profit remain fully active during this window.
            </p>
          </div>
        )}

        <div>
          <Label htmlFor="closeLotSize">Lot Size to Close (max {position?.lotSize})</Label>
          <Input
            id="closeLotSize"
            type="text"
            inputMode="decimal"
            value={lotSize}
            onChange={(e) => setLotSize(sanitizeDecimal(e.target.value))}
          />
        </div>

        <div className="flex gap-2">
          {QUICK_FRACTIONS.map((fraction) => (
            <button
              key={fraction}
              type="button"
              onClick={() => position && setLotSize((Math.round(position.lotSize * fraction * 100) / 100).toString())}
              className={cn(
                "flex-1 rounded-[var(--radius)] border border-surface-border py-1.5 text-xs font-medium text-muted-2 hover:border-accent-a hover:text-accent-a",
              )}
            >
              {fraction === 1 ? "Full" : `${fraction * 100}%`}
            </button>
          ))}
        </div>

        {error && <p className="text-sm text-danger">{error}</p>}

        <div className="flex justify-end gap-3 pt-2">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button variant="danger" onClick={onSubmit} disabled={submitting || secondsRemaining > 0}>
            {submitting ? "Closing..." : secondsRemaining > 0 ? `Locked ${secondsRemaining}s` : isFull ? "Close Position" : "Close Partial"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

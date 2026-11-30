"use client";

import { useEffect, useId, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useConfirmStore, resolveConfirm } from "@/store/confirmStore";
import { Button } from "./Button";
import { Input, Label } from "./Input";
import { cn } from "@/lib/cn";

export function ConfirmDialogHost() {
  const state = useConfirmStore();
  const [reason, setReason] = useState("");
  const titleId = useId();
  const descId = useId();

  function handleClose(confirmed: boolean) {
    resolveConfirm({ confirmed, reason: reason.trim() || undefined });
    setReason("");
  }

  // Escape dismisses the same as Cancel - a confirm dialog blocking on a
  // required reason previously had no keyboard way out at all besides
  // clicking Cancel with the mouse.
  useEffect(() => {
    if (!state.open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") handleClose(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open]);

  if (!state.open) return null;

  const danger = state.tone === "danger";

  return (
    <div
      className="animate-modal-backdrop-in fixed inset-0 z-[110] flex items-center justify-center bg-black/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose(false);
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={state.description ? descId : undefined}
        className="animate-modal-in w-full max-w-sm rounded-[var(--radius)] border border-surface-border bg-surface p-6"
      >
        <div className="flex items-start gap-3">
          <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius)]", danger ? "bg-danger/8 text-danger" : "bg-surface-2 text-foreground")}>
            <AlertTriangle size={18} />
          </span>
          <div>
            <h3 id={titleId} className="text-base font-semibold text-foreground">
              {state.title}
            </h3>
            {state.description && (
              <p id={descId} className="mt-1 text-sm text-muted">
                {state.description}
              </p>
            )}
          </div>
        </div>

        {state.requireReason && (
          <div className="mt-4">
            <Label htmlFor="confirm-reason">{state.reasonLabel ?? "Reason"}</Label>
            <Input id="confirm-reason" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
          </div>
        )}

        <div className="mt-6 flex justify-end gap-3">
          <Button variant="ghost" size="sm" onClick={() => handleClose(false)}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            size="sm"
            onClick={() => handleClose(true)}
            disabled={state.requireReason && !reason.trim()}
          >
            {state.confirmLabel ?? "Confirm"}
          </Button>
        </div>
      </div>
    </div>
  );
}

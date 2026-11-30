"use client";

import { useEffect, useRef } from "react";
import { CheckCircle2, XCircle, Info, AlertTriangle, X } from "lucide-react";
import { useToastStore, ToastItem, ToastTone } from "@/store/toastStore";
import { cn } from "@/lib/cn";

const ICONS: Record<ToastTone, typeof CheckCircle2> = {
  success: CheckCircle2,
  error: XCircle,
  info: Info,
  warning: AlertTriangle,
};

const TONE_CLASSES: Record<ToastTone, string> = {
  success: "border-success/30 text-success",
  error: "border-danger/30 text-danger",
  info: "border-accent-a/30 text-accent-a",
  warning: "border-warning/30 text-warning",
};

const AUTO_DISMISS_MS = 5000;

function ToastCard({ toast }: { toast: ToastItem }) {
  const dismiss = useToastStore((s) => s.dismiss);
  const Icon = ICONS[toast.tone];
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function startTimer() {
    timerRef.current = setTimeout(() => dismiss(toast.id), AUTO_DISMISS_MS);
  }

  useEffect(() => {
    startTimer();
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toast.id]);

  return (
    <div
      // A toast auto-dismissing on a fixed clock regardless of whether
      // anyone's actually reading it loses exactly the message someone needs
      // most - an error explaining why something just failed - if their eyes
      // (or a screen reader) haven't gotten to it yet. Hovering pauses the
      // clock; leaving restarts it fresh rather than resuming a partial timer,
      // so a message that was fully read once already still gets dismissed
      // promptly on mouse-out instead of lingering for however long is left.
      onMouseEnter={() => {
        if (timerRef.current) clearTimeout(timerRef.current);
      }}
      onMouseLeave={startTimer}
      className={cn(
        "animate-toast-in flex w-80 max-w-[calc(100vw-3rem)] items-start gap-3 rounded-[var(--radius)] border bg-surface p-3.5",
        TONE_CLASSES[toast.tone],
      )}
    >
      <Icon size={18} className="mt-0.5 shrink-0" />
      <div className="flex-1">
        <p className="text-sm font-semibold text-foreground">{toast.title}</p>
        {toast.description && <p className="mt-0.5 text-xs text-muted">{toast.description}</p>}
      </div>
      <button onClick={() => dismiss(toast.id)} aria-label="Dismiss notification" className="text-muted-2 hover:text-foreground">
        <X size={14} />
      </button>
    </div>
  );
}

export function Toaster() {
  const toasts = useToastStore((s) => s.toasts);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed bottom-6 right-6 z-[100] flex flex-col gap-3">
      {toasts.map((t) => (
        <div key={t.id} className="pointer-events-auto">
          <ToastCard toast={t} />
        </div>
      ))}
    </div>
  );
}

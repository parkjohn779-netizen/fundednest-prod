"use client";

import { ReactNode, useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Wraps Tab at the ends of the dialog, so keyboard focus can't land on the page behind it. */
function keepFocusInside(e: KeyboardEvent, dialog: HTMLElement | null) {
  const focusable = dialog ? Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)) : [];
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === dialog)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);

  // The latest onClose, readable from the effect below without being one of
  // its deps. Callers pass inline closures, so onClose gets a NEW identity
  // on every parent render - and on the trading terminal the parent
  // re-renders on every quote tick, several times a second. When this
  // effect depended on onClose directly, each tick re-ran it and the
  // focus() call yanked focus out of whatever field the trader was typing
  // in - keystrokes landed on the dialog wrapper and vanished, making
  // every input in the modify/close modals effectively read-only in
  // production while buttons (which don't need sustained focus) kept
  // working.
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Escape-to-close and initial focus - neither existed before, so a
  // keyboard-only user had no way to dismiss a modal and a screen reader
  // never got told focus had moved into a dialog at all. Runs ONLY on the
  // closed -> open transition (deps: [open]), never on parent re-renders.
  useEffect(() => {
    if (!open) return;
    const returnFocusTo = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key === "Tab") keepFocusInside(e, dialogRef.current);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      returnFocusTo?.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="animate-modal-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="animate-modal-in max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-[var(--radius)] border border-surface-border bg-surface p-6 outline-none"
      >
        <div className="mb-6 flex items-center justify-between">
          <h2 id={titleId} className="text-lg font-semibold text-foreground">
            {title}
          </h2>
          <button onClick={onClose} aria-label="Close dialog" className="text-muted hover:text-foreground">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

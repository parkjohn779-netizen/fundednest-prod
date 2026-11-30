"use client";

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { FAQ_ITEMS } from "@/lib/faqData";

export function FaqAccordion() {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const idPrefix = useId();

  return (
    <div className="mx-auto max-w-3xl divide-y divide-surface-border rounded-[var(--radius)] border border-surface-border bg-surface">
      {FAQ_ITEMS.map((item, i) => {
        const isOpen = openIndex === i;
        const panelId = `${idPrefix}-panel-${i}`;
        const buttonId = `${idPrefix}-button-${i}`;
        return (
          <div key={item.question}>
            <button
              id={buttonId}
              onClick={() => setOpenIndex(isOpen ? null : i)}
              aria-expanded={isOpen}
              aria-controls={panelId}
              className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
            >
              <span className="text-sm font-semibold text-foreground">{item.question}</span>
              <ChevronDown size={18} className={cn("shrink-0 text-muted-2 transition-transform", isOpen && "rotate-180 text-accent-a")} />
            </button>
            {isOpen && (
              <p id={panelId} role="region" aria-labelledby={buttonId} className="px-6 pb-5 text-sm text-muted">
                {item.answer}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}

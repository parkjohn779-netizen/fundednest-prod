"use client";

import { useEffect, useRef } from "react";

/**
 * Toggles the `.is-visible` class (see `.reveal` in globals.css) once the
 * element scrolls into view, so marketing sections fade/slide in without
 * pulling in an animation library. Pass `delayMs` to stagger items in a grid
 * via the `--reveal-delay` custom property.
 */
export function useScrollReveal<T extends HTMLElement>(delayMs = 0) {
  const ref = useRef<T | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (typeof IntersectionObserver === "undefined") {
      el.classList.add("is-visible");
      return;
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          el.classList.add("is-visible");
          observer.unobserve(el);
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -40px 0px" },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return { ref, style: delayMs ? ({ "--reveal-delay": `${delayMs}ms` } as React.CSSProperties) : undefined };
}

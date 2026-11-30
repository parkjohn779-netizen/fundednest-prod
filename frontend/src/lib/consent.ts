"use client";

import { useSyncExternalStore } from "react";

export type Consent = "granted" | "denied";

const STORAGE_KEY = "fundednest-cookie-consent";
const CHANGE_EVENT = "fundednest-consent-change";

function read(): Consent | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "granted" || value === "denied" ? value : null;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function setConsent(value: Consent): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, value);
  } catch {
    // Storage blocked: the choice lasts until the page closes, and nothing loads.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/** "unset" on the server and until the browser value is known, so the banner never flashes for someone who already chose. */
export function useConsent(): Consent | null | "unset" {
  return useSyncExternalStore(subscribe, read, () => "unset");
}

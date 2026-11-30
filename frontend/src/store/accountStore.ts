"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

interface AccountState {
  selectedAccountId: string | null;
  setSelectedAccountId: (id: string) => void;
}

// Persisted so a reload can't quietly move a trader to a different account.
// An id that doesn't belong to this user falls back to their first account in
// useAccounts.
export const useAccountStore = create<AccountState>()(
  persist(
    (set) => ({
      selectedAccountId: null,
      setSelectedAccountId: (id) => set({ selectedAccountId: id }),
    }),
    { name: "fundednest-selected-account" },
  ),
);

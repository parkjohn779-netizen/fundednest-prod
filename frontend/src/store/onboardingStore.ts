"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

interface OnboardingState {
  hasCompletedTour: boolean;
  complete: () => void;
}

export const useOnboardingStore = create<OnboardingState>()(
  persist(
    (set) => ({
      hasCompletedTour: false,
      complete: () => set({ hasCompletedTour: true }),
    }),
    { name: "fundednest-onboarding" },
  ),
);

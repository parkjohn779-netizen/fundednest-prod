"use client";

import { create } from "zustand";

interface ConfirmOptions {
  title: string;
  description?: string;
  confirmLabel?: string;
  tone?: "default" | "danger";
  requireReason?: boolean;
  reasonLabel?: string;
}

interface ConfirmState extends ConfirmOptions {
  open: boolean;
  resolver: ((result: { confirmed: boolean; reason?: string }) => void) | null;
}

const initialState: ConfirmState = {
  open: false,
  title: "",
  resolver: null,
};

export const useConfirmStore = create<ConfirmState>(() => initialState);

export function confirmAction(options: ConfirmOptions): Promise<{ confirmed: boolean; reason?: string }> {
  return new Promise((resolve) => {
    useConfirmStore.setState({ ...options, open: true, resolver: resolve });
  });
}

export function resolveConfirm(result: { confirmed: boolean; reason?: string }) {
  const resolver = useConfirmStore.getState().resolver;
  useConfirmStore.setState({ open: false, resolver: null });
  resolver?.(result);
}

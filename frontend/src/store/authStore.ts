"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { disconnectSocket } from "@/lib/socket";

export interface AuthUser {
  _id: string;
  fullName: string;
  email: string;
  role: "trader" | "admin" | "super_admin" | "risk_manager" | "support";
  mustResetPassword?: boolean;
  isEmailVerified?: boolean;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: AuthUser | null;
  setSession: (data: { accessToken: string; refreshToken: string; user: AuthUser }) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      accessToken: null,
      refreshToken: null,
      user: null,
      setSession: ({ accessToken, refreshToken, user }) => {
        // A stale socket authenticated as the previous user must not survive
        // a session swap on a shared browser (login-as-trader, or a second
        // account logging in on the same tab) - socket.io-client wouldn't
        // re-handshake with the new token on its own since the connection
        // is still alive.
        const previousUserId = get().user?._id;
        if (previousUserId && previousUserId !== user._id) disconnectSocket();
        set({ accessToken, refreshToken, user });
      },
      clearSession: () => {
        disconnectSocket();
        set({ accessToken: null, refreshToken: null, user: null });
      },
    }),
    { name: "fundednest-auth" },
  ),
);

// Tabs share this session, so a login, refresh or logout in one has to reach
// the others. Without this a tab keeps using a token that has been rotated.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === "fundednest-auth") void useAuthStore.persist.rehydrate();
  });
}

"use client";

import { useEffect, useRef } from "react";
import { getSocket } from "@/lib/socket";
import { useAuthStore } from "@/store/authStore";

export function useSocketEvent<T = unknown>(event: string, handler: (payload: T) => void) {
  const accessToken = useAuthStore((s) => s.accessToken);
  const handlerRef = useRef(handler);

  // Ref writes must happen in an effect, not during render (React 19 flags
  // this - concurrent rendering can invoke the render body more than once
  // without committing, and a ref write during render doesn't play by the
  // same rules as state).
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!accessToken) return;
    const socket = getSocket(accessToken);
    // Bounce through a ref so re-renders that pass a new `handler` closure
    // (e.g. one that closes over the currently selected account) don't
    // require tearing down and re-registering the socket listener - the
    // old effect never runs again once `accessToken`/`event` are stable, so
    // a handler captured only at mount time would silently go stale.
    const listener = (payload: T) => handlerRef.current(payload);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [accessToken, event]);
}

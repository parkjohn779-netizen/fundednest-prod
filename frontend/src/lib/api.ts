"use client";

import { API_URL } from "./config";
import { useAuthStore } from "@/store/authStore";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

interface RequestOptions extends RequestInit {
  auth?: boolean;
}

let deviceFingerprint: string | null = null;

function getDeviceFingerprint(): string {
  if (deviceFingerprint) return deviceFingerprint;
  if (typeof window === "undefined") return "server";

  const stored = window.localStorage.getItem("fundednest-device-fp");
  if (stored) {
    deviceFingerprint = stored;
    return stored;
  }

  const generated = crypto.randomUUID();
  window.localStorage.setItem("fundednest-device-fp", generated);
  deviceFingerprint = generated;
  return generated;
}

async function rawRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { auth = true, headers, ...rest } = options;
  const state = useAuthStore.getState();

  const finalHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Device-Fingerprint": getDeviceFingerprint(),
    ...(headers as Record<string, string>),
  };

  if (auth && state.accessToken) {
    finalHeaders.Authorization = `Bearer ${state.accessToken}`;
  }

  const res = await fetch(`${API_URL}${path}`, { ...rest, headers: finalHeaders });
  const isJson = res.headers.get("content-type")?.includes("application/json");
  const body = isJson ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(body?.message ?? res.statusText, res.status, body?.code, body?.details);
  }

  return body?.data as T;
}

let pendingRefresh: Promise<boolean> | null = null;

/**
 * Shared by the REST 401 retry path below and the socket's connect_error
 * handler (lib/socket.ts) - refresh tokens are single-use and rotated
 * server-side (auth.service.ts revokes the old DeviceSession on every
 * refresh), so two independent callers racing to refresh at the same
 * moment - e.g. a REST call 401s at the same time the socket reconnects
 * after a long sleep - would have the loser's call rejected as "already
 * used" and wrongly log the user out. Coalescing into one in-flight
 * promise means every caller shares the outcome of a single round-trip.
 */
export function refreshSession(): Promise<boolean> {
  if (pendingRefresh) return pendingRefresh;
  pendingRefresh = doRefresh().finally(() => {
    pendingRefresh = null;
  });
  return pendingRefresh;
}

/**
 * The lock extends the coalescing above across tabs, which share one stored
 * refresh token. A tab that waited re-reads storage first: if another tab has
 * already rotated the token, that tab's session is the answer.
 */
async function doRefresh(): Promise<boolean> {
  const tokenAtStart = useAuthStore.getState().refreshToken;
  if (!tokenAtStart) return false;

  const refresh = () => refreshWithLatestToken(tokenAtStart);
  return navigator.locks ? navigator.locks.request("fundednest-auth-refresh", refresh) : refresh();
}

async function refreshWithLatestToken(tokenAtStart: string): Promise<boolean> {
  await useAuthStore.persist.rehydrate();
  const state = useAuthStore.getState();
  if (!state.refreshToken) return false;
  if (state.refreshToken !== tokenAtStart) return true;

  try {
    const data = await rawRequest<{ user: import("@/store/authStore").AuthUser; accessToken: string; refreshToken: string }>(
      "/auth/refresh",
      { method: "POST", body: JSON.stringify({ refreshToken: state.refreshToken }), auth: false },
    );
    state.setSession(data);
    return true;
  } catch (err) {
    // Only a real rejection from the server (expired past its 30-day TTL,
    // revoked, already used) means the session is actually over. A network
    // failure to even reach the server - offline, DNS blip, sleep/wake mid-
    // request - says nothing about whether the refresh token is still
    // valid, so leave the session intact for the next attempt instead of
    // logging the user out over a transient connectivity gap. The same goes
    // for a 429 or a 5xx during a deploy: neither is a verdict on the token.
    if (err instanceof ApiError && (err.status === 401 || err.status === 403)) state.clearSession();
    return false;
  }
}

/**
 * Ends the session on the server as well as in this browser: clearing only the
 * local copy leaves the refresh token working for the rest of its 30 days.
 * The local session is cleared even if the call fails, because the user asked
 * to be logged out.
 */
export async function logout(): Promise<void> {
  const { refreshToken, clearSession } = useAuthStore.getState();
  try {
    if (refreshToken) await api.post("/auth/logout", { refreshToken });
  } catch {
    // Nothing useful to show: the local session ends either way.
  }
  clearSession();
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  try {
    return await rawRequest<T>(path, options);
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && options.auth !== false) {
      const refreshed = await refreshSession();
      if (refreshed) return rawRequest<T>(path, options);
    }
    throw err;
  }
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => apiRequest<T>(path, { ...options, method: "GET" }),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: "POST", body: body ? JSON.stringify(body) : undefined }),
  patch: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: "PATCH", body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown, options?: RequestOptions) =>
    apiRequest<T>(path, { ...options, method: "PUT", body: body ? JSON.stringify(body) : undefined }),
  delete: <T>(path: string, options?: RequestOptions) => apiRequest<T>(path, { ...options, method: "DELETE" }),
  /** Multipart upload. The browser sets the boundary, so no Content-Type here. */
  upload: async <T>(path: string, form: FormData): Promise<T> => {
    const send = () => {
      const { accessToken } = useAuthStore.getState();
      return fetch(`${API_URL}${path}`, { method: "POST", body: form, headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined });
    };
    let res = await send();
    if (res.status === 401 && (await refreshSession())) res = await send();
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError(body?.message ?? res.statusText, res.status, body?.code, body?.details);
    return body?.data as T;
  },
  /** Fetches a protected file and opens it in a new tab, since a plain link can't carry the token. */
  openFile: async (path: string) => {
    const fetchFile = () => {
      const { accessToken } = useAuthStore.getState();
      return fetch(`${API_URL}${path}`, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined });
    };
    let res = await fetchFile();
    if (res.status === 401 && (await refreshSession())) res = await fetchFile();
    if (!res.ok) throw new ApiError(res.statusText, res.status);
    const url = URL.createObjectURL(await res.blob());
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },
  download: async (path: string, filename: string) => {
    const fetchFile = () => {
      const { accessToken } = useAuthStore.getState();
      return fetch(`${API_URL}${path}`, { headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined });
    };
    let res = await fetchFile();
    if (res.status === 401 && (await refreshSession())) res = await fetchFile();
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new ApiError(body?.message ?? res.statusText, res.status, body?.code, body?.details);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  },
};

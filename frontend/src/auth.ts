import { useMemo, useSyncExternalStore } from "react";
import type { User } from "./types";

export interface Session {
  token: string;
  user: User;
}

const KEY = "collabnote.session";
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((l) => l());
}

function parse(raw: string | null): Session | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value === "object" && value !== null && "token" in value && "user" in value) {
      return value as Session;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadSession(): Session | null {
  return parse(localStorage.getItem(KEY));
}

export function saveSession(session: Session): void {
  localStorage.setItem(KEY, JSON.stringify(session));
  notify();
}

export function clearSession(): void {
  localStorage.removeItem(KEY);
  notify();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

export function useSession(): Session | null {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY));
  return useMemo(() => parse(raw), [raw]);
}

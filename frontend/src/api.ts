import { clearSession, loadSession, type Session } from "./auth";
import type { DocumentSummary } from "./types";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = loadSession()?.token;
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`/api/v1${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Cannot reach the server", 0, "NETWORK");
  }

  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401) clearSession();
    const err = (data ?? {}) as { error?: string; code?: string };
    throw new ApiError(err.error ?? `Request failed (${res.status})`, res.status, err.code ?? "UNKNOWN");
  }
  return data as T;
}

export const login = (username: string) => request<Session>("POST", "/auth/login", { username });
export const listDocuments = () => request<DocumentSummary[]>("GET", "/documents");
export const createDocument = (title: string) => request<DocumentSummary>("POST", "/documents", { title });
export const renameDocument = (id: string, title: string) =>
  request<DocumentSummary>("PATCH", `/documents/${encodeURIComponent(id)}`, { title });
export const deleteDocument = (id: string) => request<void>("DELETE", `/documents/${encodeURIComponent(id)}`);

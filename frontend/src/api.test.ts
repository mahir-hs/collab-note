import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, listDocuments, renameDocument } from "./api";
import { loadSession, saveSession } from "./auth";

const user = { id: "u1", username: "me", color: "#b4532a" };
const respond = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("api", () => {
  it("sends the bearer token and JSON body", async () => {
    saveSession({ token: "tok", user });
    const fetchMock = vi.fn().mockResolvedValue(respond(200, { id: "d1", title: "New" }));
    vi.stubGlobal("fetch", fetchMock);

    await renameDocument("d1", "New");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/v1/documents/d1");
    expect(init.method).toBe("PATCH");
    expect(init.headers).toMatchObject({ Authorization: "Bearer tok", "Content-Type": "application/json" });
    expect(init.body).toBe(JSON.stringify({ title: "New" }));
  });

  it("clears the session and throws a typed error on 401", async () => {
    saveSession({ token: "expired", user });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(401, { error: "Invalid token", code: "UNAUTHORIZED" })));

    const err = await listDocuments().catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, code: "UNAUTHORIZED", message: "Invalid token" });
    expect(loadSession()).toBeNull();
  });

  it("keeps the session on other errors", async () => {
    saveSession({ token: "tok", user });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respond(404, { error: "Document not found", code: "NOT_FOUND" })));
    await expect(renameDocument("x", "y")).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });
    expect(loadSession()).not.toBeNull();
  });

  it("reports an unreachable server as a NETWORK error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("failed")));
    await expect(listDocuments()).rejects.toMatchObject({ status: 0, code: "NETWORK" });
  });
});

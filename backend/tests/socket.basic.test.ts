import type { Socket } from "socket.io-client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/lib/prisma";
import { getRedisClient } from "../src/lib/redis";
import { login, startTestServer, type LoggedIn, type TestServer } from "./helpers";
import {
  closeSockets,
  connect,
  createDocument,
  emit,
  join,
  nextEvent,
  readDocument,
  type OpEvent,
  type PresenceEvent,
} from "./helpers/socket";

let server: TestServer;
let alice: LoggedIn;
let bob: LoggedIn;
let docId: string;

beforeAll(async () => {
  server = await startTestServer();
});

afterAll(async () => {
  await server.close();
});

beforeEach(async () => {
  alice = await login(server.url, "alice");
  bob = await login(server.url, "bob");
  docId = await createDocument(server.url, alice.token);
});

afterEach(() => closeSockets());

const insert = (pos: number, text: string) => ({ type: "insert", pos, text }) as const;
const del = (pos: number, length: number) => ({ type: "delete", pos, length }) as const;

async function sendOp(socket: Socket, baseVersion: number, ops: unknown[]) {
  return emit(socket, "doc:op", { docId, baseVersion, ops });
}

describe("handshake", () => {
  it("refuses a connection without a token", async () => {
    await expect(connect(server.url)).rejects.toThrow("UNAUTHORIZED");
  });

  it("refuses a connection with a bad token", async () => {
    await expect(connect(server.url, "not-a-jwt")).rejects.toThrow("UNAUTHORIZED");
  });

  it("accepts a valid token", async () => {
    const socket = await connect(server.url, alice.token);
    expect(socket.connected).toBe(true);
  });
});

describe("doc:join", () => {
  it("answers an error for an unknown document", async () => {
    const socket = await connect(server.url, alice.token);
    const ack = await emit(socket, "doc:join", { docId: "00000000-0000-4000-8000-000000000000" });
    expect(ack).toEqual({ ok: false, error: "Document not found" });
  });

  it.each([[null], ["x"], [{}], [{ docId: "nope" }], [{ docId: 7 }]])("rejects payload %j", async (payload) => {
    const socket = await connect(server.url, alice.token);
    const ack = await emit(socket, "doc:join", payload);
    expect(ack.ok).toBe(false);
  });

  it("returns the document and the user list", async () => {
    const socket = await connect(server.url, alice.token);
    const ack = await join(socket, docId);
    expect(ack.doc).toEqual({ id: docId, title: "Doc", content: "", version: 0 });
    expect(ack.users).toEqual([alice.user]);
  });
});

describe("presence", () => {
  it("tells the room when a second user joins", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    const seen = nextEvent<PresenceEvent>(a, "presence", (p) => p.users.length === 2);
    const b = await connect(server.url, bob.token);
    const ack = await join(b, docId);
    const presence = await seen;
    expect(presence.docId).toBe(docId);
    expect(presence.users.map((u) => u.username).sort()).toEqual(["alice", "bob"]);
    expect(ack.users).toHaveLength(2);
  });

  it("counts two tabs of one user once but stores both sockets", async () => {
    const a1 = await connect(server.url, alice.token);
    const a2 = await connect(server.url, alice.token);
    await join(a1, docId);
    const ack = await join(a2, docId);
    expect(ack.users).toEqual([alice.user]);
    const redis = await getRedisClient();
    expect(await redis.hLen(`presence:${docId}`)).toBe(2);
  });

  it("keeps a safety TTL on the presence hash", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    const redis = await getRedisClient();
    expect(await redis.ttl(`presence:${docId}`)).toBeGreaterThan(0);
  });

  it("removes a user on leave", async () => {
    const a = await connect(server.url, alice.token);
    const b = await connect(server.url, bob.token);
    await join(a, docId);
    await join(b, docId);
    const seen = nextEvent<PresenceEvent>(a, "presence", (p) => p.users.length === 1);
    expect(await emit(b, "doc:leave", { docId })).toEqual({ ok: true });
    expect((await seen).users).toEqual([alice.user]);
  });

  it("removes a user on disconnect", async () => {
    const a = await connect(server.url, alice.token);
    const b = await connect(server.url, bob.token);
    await join(a, docId);
    await join(b, docId);
    const seen = nextEvent<PresenceEvent>(a, "presence", (p) => p.users.length === 1);
    b.close();
    expect((await seen).users).toEqual([alice.user]);
    const redis = await getRedisClient();
    expect(await redis.hLen(`presence:${docId}`)).toBe(1);
  });

  it("keeps the user listed while one of two tabs remains", async () => {
    const a1 = await connect(server.url, alice.token);
    const a2 = await connect(server.url, alice.token);
    const b = await connect(server.url, bob.token);
    await join(a1, docId);
    await join(a2, docId);
    await join(b, docId);
    const seen = nextEvent<PresenceEvent>(b, "presence", () => true);
    a1.close();
    expect((await seen).users.map((u) => u.username).sort()).toEqual(["alice", "bob"]);
  });
});

describe("doc:op", () => {
  it("delivers a transformed op to others and acks the sender", async () => {
    const a = await connect(server.url, alice.token);
    const b = await connect(server.url, bob.token);
    await join(a, docId);
    await join(b, docId);

    const first = nextEvent<OpEvent>(b, "doc:op");
    expect(await sendOp(a, 0, [insert(0, "X")])).toEqual({ ok: true, version: 1, count: 1 });
    expect(await first).toEqual({ docId, ops: [insert(0, "X")], version: 1, userId: alice.user.id });

    const second = nextEvent<OpEvent>(a, "doc:op");
    expect(await sendOp(b, 0, [insert(0, "Y")])).toEqual({ ok: true, version: 2, count: 1 });
    expect(await second).toEqual({ docId, ops: [insert(1, "Y")], version: 2, userId: bob.user.id });
  });

  it("persists content, version and consecutive operation rows", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    await sendOp(a, 0, [insert(0, "hello"), insert(5, " world")]);
    const ack = await sendOp(a, 2, [del(0, 6)]);
    expect(ack).toEqual({ ok: true, version: 3, count: 1 });

    expect(await readDocument(docId)).toEqual({ content: "world", version: 3 });
    const rows = await prisma.documentOperation.findMany({ where: { documentId: docId }, orderBy: { version: "asc" } });
    expect(rows.map((r) => r.version)).toEqual([1, 2, 3]);
    expect(rows.map((r) => r.operation)).toEqual([insert(0, "hello"), insert(5, " world"), del(0, 6)]);
    expect(rows.every((r) => r.userId === alice.user.id)).toBe(true);
  });

  it("acks count 0 and broadcasts nothing when transformation removes the batch", async () => {
    const a = await connect(server.url, alice.token);
    const b = await connect(server.url, bob.token);
    await join(a, docId);
    await join(b, docId);
    await sendOp(a, 0, [insert(0, "abcdef")]);
    await sendOp(a, 1, [del(0, 3)]);

    const received: OpEvent[] = [];
    a.on("doc:op", (e: OpEvent) => received.push(e));
    expect(await sendOp(b, 1, [del(0, 3)])).toEqual({ ok: true, version: 2, count: 0 });
    await emit(a, "doc:leave", { docId });
    expect(received).toEqual([]);
    expect(await readDocument(docId)).toEqual({ content: "def", version: 2 });
  });

  it("rejects a baseVersion ahead of the server", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    const ack = await sendOp(a, 5, [insert(0, "x")]);
    expect(ack.ok).toBe(false);
    expect(await readDocument(docId)).toEqual({ content: "", version: 0 });
  });

  it("rejects ops that fall outside the document without changing it", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    await sendOp(a, 0, [insert(0, "abc")]);
    for (const op of [del(2, 5), insert(9, "x")]) {
      expect((await sendOp(a, 1, [op])).ok).toBe(false);
    }
    expect(await readDocument(docId)).toEqual({ content: "abc", version: 1 });
  });

  it("rejects ops from a socket that has not joined the document", async () => {
    const a = await connect(server.url, alice.token);
    const ack = await sendOp(a, 0, [insert(0, "x")]);
    expect(ack).toEqual({ ok: false, error: "Join the document first" });
    expect(await readDocument(docId)).toEqual({ content: "", version: 0 });
  });

  it("rejects ops after leaving the document", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    await emit(a, "doc:leave", { docId });
    expect((await sendOp(a, 0, [insert(0, "x")])).ok).toBe(false);
  });

  it("rejects ops for a document that does not exist", async () => {
    const a = await connect(server.url, alice.token);
    const ghost = "00000000-0000-4000-8000-000000000000";
    const ack = await emit(a, "doc:op", { docId: ghost, baseVersion: 0, ops: [insert(0, "x")] });
    expect(ack.ok).toBe(false);
  });
});

describe("hostile input", () => {
  const long = (n: number) => "x".repeat(n);
  const badPayloads: [string, unknown][] = [
    ["null", null],
    ["a string", "garbage"],
    ["an empty object", {}],
    ["bad doc id", { docId: "nope", baseVersion: 0, ops: [insert(0, "x")] }],
    ["negative baseVersion", { baseVersion: -1, ops: [insert(0, "x")] }],
    ["fractional baseVersion", { baseVersion: 0.5, ops: [insert(0, "x")] }],
    ["string baseVersion", { baseVersion: "0", ops: [insert(0, "x")] }],
    ["no ops", { baseVersion: 0, ops: [] }],
    ["ops not an array", { baseVersion: 0, ops: insert(0, "x") }],
    ["101 ops", { baseVersion: 0, ops: Array.from({ length: 101 }, () => insert(0, "x")) }],
    ["unknown op type", { baseVersion: 0, ops: [{ type: "replace", pos: 0, text: "x" }] }],
    ["negative position", { baseVersion: 0, ops: [insert(-1, "x")] }],
    ["fractional position", { baseVersion: 0, ops: [insert(0.5, "x")] }],
    ["empty insert", { baseVersion: 0, ops: [insert(0, "")] }],
    ["non-string insert", { baseVersion: 0, ops: [{ type: "insert", pos: 0, text: 5 }] }],
    ["zero-length delete", { baseVersion: 0, ops: [del(0, 0)] }],
    ["oversized insert", { baseVersion: 0, ops: [insert(0, long(100_001))] }],
  ];

  it.each(badPayloads)("rejects %s and keeps serving", async (_name, partial) => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    const payload = typeof partial === "object" && partial !== null ? { docId, ...partial } : partial;
    expect((await emit(a, "doc:op", payload)).ok).toBe(false);
    expect(await sendOp(a, 0, [insert(0, "fine")])).toEqual({ ok: true, version: 1, count: 1 });
  });

  it("survives events sent without an ack callback", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    a.emit("doc:op", "garbage");
    a.emit("doc:join");
    a.emit("doc:leave", 12);
    a.emit("doc:op", { docId, baseVersion: 0, ops: [insert(0, "x")] });
    expect(await sendOp(a, 0, [insert(0, "y")])).toMatchObject({ ok: true, count: 1 });
    expect((await readDocument(docId)).version).toBe(2);
  });

  it("accepts an insert of exactly the maximum length", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    expect(await sendOp(a, 0, [insert(0, long(100_000))])).toEqual({ ok: true, version: 1, count: 1 });
  });

  it("refuses to grow the document past 500000 characters", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    for (let version = 0; version < 5; version++) {
      expect((await sendOp(a, version, [insert(0, long(100_000))])).ok).toBe(true);
    }
    const ack = await sendOp(a, 5, [insert(0, "x")]);
    expect(ack).toEqual({ ok: false, error: "Document would exceed the size limit" });
    expect(await sendOp(a, 5, [del(0, 1)])).toEqual({ ok: true, version: 6, count: 1 });
    expect(await sendOp(a, 6, [insert(0, "x")])).toEqual({ ok: true, version: 7, count: 1 });
  });

  it("rejects a client more than 1000 versions behind with Resync required", async () => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    await prisma.document.update({ where: { id: docId }, data: { version: 1001 } });
    expect(await sendOp(a, 0, [insert(0, "x")])).toEqual({ ok: false, error: "Resync required" });
    expect((await sendOp(a, 1, [insert(0, "x")])).ok).toBe(true);
  });

  it.each([["a\u0000b"], ["\ud83d"]])("rejects unstorable insert text %j without an internal error", async (text) => {
    const a = await connect(server.url, alice.token);
    await join(a, docId);
    const ack = await sendOp(a, 0, [insert(0, text)]);
    expect(ack.ok).toBe(false);
    expect(ack.error).toContain("cannot be stored");
  });
});

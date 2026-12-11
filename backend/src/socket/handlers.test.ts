import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Server, Socket } from "socket.io";

const presence = vi.hoisted(() => ({
  addPresence: vi.fn(),
  removePresence: vi.fn(),
  listPresence: vi.fn(),
}));
const findUnique = vi.hoisted(() => vi.fn());

vi.mock("./presence", () => presence);
vi.mock("../lib/prisma", () => ({ prisma: { document: { findUnique } } }));

import { PRESENCE_TIMEOUT_MS, registerHandlers } from "./handlers";

const docId = "00000000-0000-4000-8000-000000000000";
const user = { id: "u1", username: "alice", color: "#fff" };
const doc = { id: docId, title: "T", content: "hi", version: 3 };

type Handler = (payload: unknown, ack: (r: object) => void) => void;

function setup() {
  const handlers = new Map<string, Handler>();
  const emit = vi.fn();
  const io = { to: vi.fn(() => ({ emit })) } as unknown as Server;
  const socket = {
    id: "s1",
    connected: true,
    data: { user },
    rooms: new Set<string>(),
    on: (event: string, handler: Handler) => handlers.set(event, handler),
    join: vi.fn(async (room: string) => void socket.rooms.add(room)),
    leave: vi.fn(async (room: string) => void socket.rooms.delete(room)),
  };
  const inflight = new Set<Promise<void>>();
  registerHandlers(io, socket as unknown as Socket, inflight);
  const call = (event: string, payload: unknown) =>
    new Promise<Record<string, unknown>>((resolve) => handlers.get(event)?.(payload, (r) => resolve(r as Record<string, unknown>)));
  return { socket, emit, call, handlers, inflight };
}

beforeEach(() => {
  presence.addPresence.mockResolvedValue(undefined);
  presence.removePresence.mockResolvedValue(undefined);
  presence.listPresence.mockResolvedValue([user]);
  findUnique.mockResolvedValue(doc);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("doc:join", () => {
  it("reads the document last, after join and presence", async () => {
    const order: string[] = [];
    presence.addPresence.mockImplementation(async () => void order.push("add"));
    presence.listPresence.mockImplementation(async () => (order.push("list"), [user]));
    findUnique.mockImplementation(async () => (order.push("doc"), doc));
    const { call } = setup();
    const ack = await call("doc:join", { docId });
    expect(order).toEqual(["add", "list", "doc"]);
    expect(ack).toEqual({ ok: true, doc, users: [user] });
  });

  it("acks an error instead of hanging when presence is unavailable", async () => {
    vi.useFakeTimers();
    presence.addPresence.mockReturnValue(new Promise(() => undefined));
    const { call, socket } = setup();
    const ack = call("doc:join", { docId });
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMEOUT_MS);
    expect(await ack).toEqual({ ok: false, error: "Presence service unavailable" });
    expect(socket.rooms.has(`doc:${docId}`)).toBe(false);
  });

  it("removes the entry and does not broadcast when the socket disconnected during addPresence", async () => {
    const { call, socket, emit } = setup();
    presence.addPresence.mockImplementation(async () => {
      socket.connected = false;
    });
    const ack = await call("doc:join", { docId });
    expect(ack).toEqual({ ok: false, error: "Disconnected" });
    expect(presence.removePresence).toHaveBeenCalledWith(docId, "s1");
    expect(emit).not.toHaveBeenCalled();
    expect(findUnique).not.toHaveBeenCalled();
  });

  it("cleans up presence for an unknown document without broadcasting", async () => {
    findUnique.mockResolvedValue(null);
    const { call, emit } = setup();
    expect(await call("doc:join", { docId })).toEqual({ ok: false, error: "Document not found" });
    expect(presence.removePresence).toHaveBeenCalledWith(docId, "s1");
    expect(emit).not.toHaveBeenCalled();
  });
});

describe("doc:leave and disconnect", () => {
  it("doc:leave acks an error when Redis hangs", async () => {
    vi.useFakeTimers();
    presence.removePresence.mockReturnValue(new Promise(() => undefined));
    const { call } = setup();
    const ack = call("doc:leave", { docId });
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMEOUT_MS);
    expect(await ack).toEqual({ ok: false, error: "Presence service unavailable" });
  });

  it("disconnect cleanup settles within the timeout when Redis hangs", async () => {
    vi.useFakeTimers();
    presence.removePresence.mockReturnValue(new Promise(() => undefined));
    const { socket, handlers, inflight } = setup();
    socket.rooms.add(`doc:${docId}`);
    (handlers.get("disconnecting") as unknown as () => void)();
    expect(inflight.size).toBe(1);
    await vi.advanceTimersByTimeAsync(PRESENCE_TIMEOUT_MS);
    await Promise.allSettled([...inflight]);
    expect(inflight.size).toBe(0);
  });
});


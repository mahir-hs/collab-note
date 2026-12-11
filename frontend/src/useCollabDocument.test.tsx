import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useCollabDocument, type SocketLike } from "./useCollabDocument";

type Handler = (...args: unknown[]) => void;
type Ack = (response: unknown) => void;

class FakeSocket {
  connected = true;
  emitted: { event: string; payload: Record<string, unknown>; ack?: Ack }[] = [];
  private handlers = new Map<string, Set<Handler>>();

  on(event: string, handler: Handler) {
    this.handlers.set(event, (this.handlers.get(event) ?? new Set()).add(handler));
  }
  off(event: string, handler: Handler) {
    this.handlers.get(event)?.delete(handler);
  }
  emit(event: string, payload: Record<string, unknown>, ack?: Ack) {
    this.emitted.push({ event, payload, ack });
  }
  trigger(event: string, payload?: unknown) {
    act(() => this.handlers.get(event)?.forEach((h) => h(payload)));
  }
  sent(event: string) {
    return this.emitted.filter((e) => e.event === event);
  }
  answer(call: { ack?: Ack }, response: unknown) {
    act(() => call.ack?.(response));
  }
}

const me = { id: "u1", username: "me", color: "#b4532a" };
const doc = (content: string, version: number) => ({ id: "d1", title: "Notes", content, version });

function Harness({ socket }: { socket: FakeSocket }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const { status, users, title, error, notice } = useCollabDocument("d1", socket as unknown as SocketLike, ref);
  return (
    <>
      <textarea ref={ref} aria-label="body" readOnly={status !== "live"} />
      <output aria-label="state">{`${status}|${users.map((u) => u.username).join(",")}|${title}|${error}`}</output>
      <p aria-label="notice">{notice}</p>
    </>
  );
}

function joined(content = "hello world", version = 3) {
  const socket = new FakeSocket();
  render(<Harness socket={socket} />);
  socket.answer(socket.sent("doc:join")[0]!, { ok: true, doc: doc(content, version), users: [me] });
  const area = screen.getByLabelText<HTMLTextAreaElement>("body");
  return { socket, area };
}

function type(area: HTMLTextAreaElement, value: string, caret = value.length) {
  area.value = value;
  area.setSelectionRange(caret, caret);
  fireEvent.input(area);
}

afterEach(() => vi.useRealTimers());

describe("useCollabDocument", () => {
  it("joins, fills the textarea and exposes title, users and live status", () => {
    const { socket, area } = joined();
    expect(socket.sent("doc:join")[0]!.payload).toEqual({ docId: "d1" });
    expect(area.value).toBe("hello world");
    expect(area.readOnly).toBe(false);
    expect(screen.getByLabelText("state").textContent).toBe("live|me|Notes|null");
  });

  it("is read-only until joined", () => {
    const socket = new FakeSocket();
    render(<Harness socket={socket} />);
    expect(screen.getByLabelText<HTMLTextAreaElement>("body").readOnly).toBe(true);
  });

  it("emits doc:op with the base version and diffed ops", () => {
    const { socket, area } = joined();
    type(area, "hello world!");
    const [op] = socket.sent("doc:op");
    expect(op!.payload).toEqual({ docId: "d1", baseVersion: 3, ops: [{ type: "insert", pos: 11, text: "!" }] });
  });

  it("holds further edits until the ack, then sends them as one batch on the new version", () => {
    const { socket, area } = joined();
    type(area, "hello world!");
    type(area, "hello world!!");
    type(area, "hello world!!!");
    expect(socket.sent("doc:op")).toHaveLength(1);

    socket.answer(socket.sent("doc:op")[0]!, { ok: true, version: 4, count: 1 });
    const ops = socket.sent("doc:op");
    expect(ops).toHaveLength(2);
    expect(ops[1]!.payload).toEqual({ docId: "d1", baseVersion: 4, ops: [{ type: "insert", pos: 12, text: "!!" }] });
  });

  it("transforms a remote op against the inflight edit and shifts a caret after it", () => {
    const { socket, area } = joined();
    type(area, "Xhello world", 12);
    socket.trigger("doc:op", { docId: "d1", ops: [{ type: "insert", pos: 5, text: "," }], version: 4, userId: "u2" });
    expect(area.value).toBe("Xhello, world");
    expect(area.selectionStart).toBe(13);

    socket.answer(socket.sent("doc:op")[0]!, { ok: true, version: 5, count: 1 });
    expect(socket.sent("doc:op")).toHaveLength(1);
  });

  it("keeps a caret that sits before the remote insert", () => {
    const { socket, area } = joined();
    type(area, "Xhello world", 2);
    socket.trigger("doc:op", { docId: "d1", ops: [{ type: "insert", pos: 5, text: "," }], version: 4, userId: "u2" });
    expect(area.value).toBe("Xhello, world");
    expect([area.selectionStart, area.selectionEnd]).toEqual([2, 2]);
  });

  it("ignores events for other documents", () => {
    const { socket, area } = joined();
    socket.trigger("doc:op", { docId: "other", ops: [{ type: "insert", pos: 0, text: "x" }], version: 4, userId: "u2" });
    expect(area.value).toBe("hello world");
  });

  it("updates the user list from presence events", () => {
    const { socket } = joined();
    socket.trigger("presence", { docId: "d1", users: [me, { id: "u2", username: "ana", color: "#2f7d4f" }] });
    expect(screen.getByLabelText("state").textContent).toBe("live|me,ana|Notes|null");
  });

  it("goes read-only on disconnect and re-joins and resets on reconnect", () => {
    const { socket, area } = joined();
    type(area, "hello world!");
    socket.trigger("disconnect");
    expect(area.readOnly).toBe(true);
    expect(screen.getByLabelText("state").textContent).toMatch(/^reconnecting/);

    socket.trigger("connect");
    const joins = socket.sent("doc:join");
    expect(joins).toHaveLength(2);
    socket.answer(joins[1]!, { ok: true, doc: doc("server truth", 9), users: [me] });
    expect(area.value).toBe("server truth");
    expect(area.readOnly).toBe(false);

    type(area, "server truth.");
    expect(socket.sent("doc:op")[1]!.payload.baseVersion).toBe(9);
  });

  it("re-joins when a version gap stays open for 3 seconds", () => {
    vi.useFakeTimers();
    const { socket } = joined();
    socket.trigger("doc:op", { docId: "d1", ops: [{ type: "insert", pos: 0, text: "x" }], version: 6, userId: "u2" });
    act(() => void vi.advanceTimersByTime(2900));
    expect(socket.sent("doc:join")).toHaveLength(1);
    act(() => void vi.advanceTimersByTime(200));
    expect(socket.sent("doc:join")).toHaveLength(2);
  });

  it("does not re-join when the gap is filled in time", () => {
    vi.useFakeTimers();
    const { socket, area } = joined();
    const op = (pos: number, text: string, version: number) => ({ docId: "d1", ops: [{ type: "insert", pos, text }], version, userId: "u2" });
    socket.trigger("doc:op", op(0, "b", 5));
    socket.trigger("doc:op", op(0, "a", 4));
    expect(area.value).toBe("bahello world");
    act(() => void vi.advanceTimersByTime(5000));
    expect(socket.sent("doc:join")).toHaveLength(1);
  });

  it("defers remote ops while an IME composition is running", () => {
    const { socket, area } = joined();
    fireEvent.compositionStart(area);
    type(area, "hello worldに");
    expect(socket.sent("doc:op")).toHaveLength(0);

    fireEvent.compositionEnd(area);
    expect(socket.sent("doc:op")[0]!.payload.ops).toEqual([{ type: "insert", pos: 11, text: "に" }]);
  });

  it("surfaces a join error and stays read-only", () => {
    const socket = new FakeSocket();
    render(<Harness socket={socket} />);
    socket.answer(socket.sent("doc:join")[0]!, { ok: false, error: "Document not found" });
    expect(screen.getByLabelText("state").textContent).toContain("Document not found");
    expect(screen.getByLabelText<HTMLTextAreaElement>("body").readOnly).toBe(true);
  });

  const notice = () => screen.getByLabelText("notice").textContent;
  const remote = (pos: number, text: string, version: number) => ({ docId: "d1", ops: [{ type: "insert", pos, text }], version, userId: "u2" });

  it("tells the user when a rejected op reverts their edits", () => {
    const { socket, area } = joined();
    type(area, "hello world!");
    socket.answer(socket.sent("doc:op")[0]!, { ok: false, error: "Resync required" });
    expect(notice()).toBe("");
    socket.answer(socket.sent("doc:join")[1]!, { ok: true, doc: doc("server", 9), users: [me] });
    expect(area.value).toBe("server");
    expect(notice()).toBe("Some of your latest changes could not be saved and were reverted: Resync required");
  });

  it("tells the user when a reconnect discards unacknowledged edits, but not otherwise", () => {
    const { socket, area } = joined();
    socket.trigger("connect");
    socket.answer(socket.sent("doc:join")[1]!, { ok: true, doc: doc("hello world", 3), users: [me] });
    expect(notice()).toBe("");

    type(area, "hello world!");
    socket.trigger("disconnect");
    socket.trigger("connect");
    socket.answer(socket.sent("doc:join")[2]!, { ok: true, doc: doc("server", 9), users: [me] });
    expect(notice()).toMatch(/^Some of your latest changes could not be saved and were reverted/);
  });

  it("does not re-join on the gap timer while a batch is inflight, then does once it is acked", () => {
    vi.useFakeTimers();
    const { socket, area } = joined();
    socket.trigger("doc:op", { ...remote(0, "x", 6) });
    type(area, "hello world!");
    act(() => void vi.advanceTimersByTime(7000));
    expect(socket.sent("doc:join")).toHaveLength(1);

    socket.answer(socket.sent("doc:op")[0]!, { ok: true, version: 4, count: 1 });
    act(() => void vi.advanceTimersByTime(3100));
    expect(socket.sent("doc:join")).toHaveLength(2);
  });

  it("does not re-join on the gap timer when the edit is made first and the gap opens later", () => {
    vi.useFakeTimers();
    const { socket, area } = joined();
    type(area, "hello world!");
    socket.trigger("doc:op", remote(0, "x", 6));
    act(() => void vi.advanceTimersByTime(9000));
    expect(socket.sent("doc:join")).toHaveLength(1);
  });

  it("still re-joins on reconnect while a batch is inflight", () => {
    const { socket, area } = joined();
    type(area, "hello world!");
    socket.trigger("connect");
    expect(socket.sent("doc:join")).toHaveLength(2);
  });

  it("ignores the stale ack of a batch dropped by a re-join", () => {
    const { socket, area } = joined();
    type(area, "hello world!");
    socket.trigger("connect");
    socket.answer(socket.sent("doc:join")[1]!, { ok: true, doc: doc("server", 9), users: [me] });
    socket.answer(socket.sent("doc:op")[0]!, { ok: true, version: 4, count: 1 });
    type(area, "server!");
    expect(socket.sent("doc:op")[1]!.payload.baseVersion).toBe(9);
  });

  it("applies an op that arrives before the join ack, and ignores one the snapshot already contains", () => {
    const socket = new FakeSocket();
    render(<Harness socket={socket} />);
    const area = screen.getByLabelText<HTMLTextAreaElement>("body");
    socket.trigger("doc:op", remote(0, ">", 4));
    socket.trigger("doc:op", remote(0, "old", 3));
    socket.answer(socket.sent("doc:join")[0]!, { ok: true, doc: doc("hello world", 3), users: [me] });
    expect(area.value).toBe(">hello world");
  });

  it("ignores late callbacks after unmount", () => {
    const socket = new FakeSocket();
    const { unmount } = render(<Harness socket={socket} />);
    const area = screen.getByLabelText<HTMLTextAreaElement>("body");
    unmount();
    socket.answer(socket.sent("doc:join")[0]!, { ok: true, doc: doc("late", 1), users: [me] });
    expect(area.value).toBe("");
  });
});

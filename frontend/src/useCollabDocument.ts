import { useCallback, useEffect, useState, type RefObject } from "react";
import { apply, diff, OTClient, transformIndex, type Op } from "@ot";
import type { Socket } from "socket.io-client";
import type { User } from "./types";

export type SocketLike = Pick<Socket, "connected" | "on" | "off" | "emit">;

export type Status = "connecting" | "live" | "reconnecting" | "offline";

type JoinResponse =
  | { ok: true; doc: { id: string; title: string; content: string; version: number }; users: User[] }
  | { ok: false; error: string };
type OpResponse = { ok: true; version: number; count: number } | { ok: false; error: string };
interface RemoteOp {
  docId: string;
  ops: Op[];
  version: number;
}
interface Presence {
  docId: string;
  users: User[];
}

const GAP_TIMEOUT_MS = 3000;

export interface CollabState {
  status: Status;
  users: User[];
  title: string | null;
  error: string | null;
  notice: string | null;
}

export function useCollabDocument(
  docId: string,
  connection: SocketLike | null,
  textarea: RefObject<HTMLTextAreaElement | null>,
): CollabState & { dismissNotice: () => void } {
  const [state, setState] = useState<CollabState>({
    status: "connecting",
    users: [],
    title: null,
    error: null,
    notice: null,
  });
  const dismissNotice = useCallback(() => setState((s) => ({ ...s, notice: null })), []);

  useEffect(() => {
    const el = textarea.current;
    if (!connection || !el) return;
    const socket = connection;

    let client: OTClient | null = null;
    let prev = "";
    let composing = false;
    let joinSeq = 0;
    let joining = false;
    let resets = 0;
    let awaitingAck = false;
    let rejection: string | null = null;
    let early: RemoteOp[] = [];
    let gapTimer: ReturnType<typeof setTimeout> | undefined;
    const deferred: (() => void)[] = [];

    const patch = (next: Partial<CollabState>) => setState((s) => ({ ...s, ...next }));

    const setText = (text: string) => {
      const start = Math.min(el.selectionStart, text.length);
      const end = Math.min(el.selectionEnd, text.length);
      el.value = text;
      el.setSelectionRange(start, end);
      prev = text;
    };

    const applyRemote = (ops: Op[]) => {
      if (ops.length === 0) return;
      const { selectionStart, selectionEnd, selectionDirection } = el;
      el.value = apply(el.value, ops);
      el.setSelectionRange(transformIndex(selectionStart, ops), transformIndex(selectionEnd, ops), selectionDirection);
      prev = el.value;
    };

    const watchGap = () => {
      if (client?.hasGap()) {
        gapTimer ??= setTimeout(() => {
          gapTimer = undefined;
          if (awaitingAck && socket.connected) return watchGap();
          join();
        }, GAP_TIMEOUT_MS);
      } else {
        clearTimeout(gapTimer);
        gapTimer = undefined;
      }
    };

    const afterComposition = (fn: () => void) => (composing ? deferred.push(fn) : fn());

    const sendBatch = (batch: { baseVersion: number; ops: Op[] }) => {
      const epoch = resets;
      awaitingAck = true;
      socket.emit("doc:op", { docId, ...batch }, (res: OpResponse) => {
        if (epoch !== resets) return;
        if (!res.ok) {
          rejection = res.error;
          return join();
        }
        awaitingAck = false;
        afterComposition(() => {
          if (!client || epoch !== resets) return;
          applyRemote(client.ack(res.version, res.count));
          watchGap();
        });
      });
    };

    function join() {
      const seq = ++joinSeq;
      joining = true;
      socket.emit("doc:join", { docId }, (res: JoinResponse) => {
        if (seq !== joinSeq) return;
        joining = false;
        if (!res.ok) return patch({ error: res.error });
        const lost = awaitingAck || rejection !== null;
        const reason = rejection ?? "you were out of sync with the server";
        awaitingAck = false;
        rejection = null;
        resets++;
        deferred.length = 0;
        clearTimeout(gapTimer);
        gapTimer = undefined;
        if (client) client.reset(res.doc.version);
        else client = new OTClient(res.doc.version, sendBatch);
        setText(res.doc.content);
        const replay = early;
        early = [];
        for (const msg of replay) applyRemote(client.receive({ ops: msg.ops, version: msg.version }));
        watchGap();
        patch({
          status: "live",
          users: res.users,
          title: res.doc.title,
          error: null,
          ...(lost && { notice: `Some of your latest changes could not be saved and were reverted: ${reason}` }),
        });
      });
    }

    const flush = () => {
      if (!client) return;
      const ops = diff(prev, el.value);
      prev = el.value;
      client.local(ops);
    };

    const onInput = () => {
      if (!composing) flush();
    };
    const onCompositionStart = () => {
      composing = true;
    };
    const onCompositionEnd = () => {
      composing = false;
      flush();
      deferred.splice(0).forEach((fn) => fn());
    };

    const onRemoteOp = (msg: RemoteOp) => {
      if (msg.docId !== docId) return;
      if (joining) {
        early.push(msg);
        return;
      }
      afterComposition(() => {
        if (!client) return;
        applyRemote(client.receive({ ops: msg.ops, version: msg.version }));
        watchGap();
      });
    };
    const onPresence = (msg: Presence) => {
      if (msg.docId === docId) patch({ users: msg.users });
    };
    const onConnect = () => join();
    const onDisconnect = () => patch({ status: "reconnecting" });
    const onConnectError = () => patch({ status: "offline" });

    el.addEventListener("input", onInput);
    el.addEventListener("compositionstart", onCompositionStart);
    el.addEventListener("compositionend", onCompositionEnd);
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("connect_error", onConnectError);
    socket.on("doc:op", onRemoteOp);
    socket.on("presence", onPresence);
    if (socket.connected) join();

    return () => {
      clearTimeout(gapTimer);
      joinSeq++;
      resets++;
      el.removeEventListener("input", onInput);
      el.removeEventListener("compositionstart", onCompositionStart);
      el.removeEventListener("compositionend", onCompositionEnd);
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("connect_error", onConnectError);
      socket.off("doc:op", onRemoteOp);
      socket.off("presence", onPresence);
      if (socket.connected) socket.emit("doc:leave", { docId });
    };
  }, [docId, connection, textarea]);

  return { ...state, dismissNotice };
}

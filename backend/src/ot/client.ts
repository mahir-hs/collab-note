import { transformPair } from "./ops";
import type { Op } from "./types";

export interface OutgoingBatch {
  baseVersion: number;
  ops: Op[];
}

export interface IncomingBatch {
  ops: Op[];
  version: number;
}

type ServerEvent =
  | { kind: "remote"; start: number; version: number; ops: Op[] }
  | { kind: "ack"; start: number; version: number };

const isNoop = (op: Op): boolean => (op.type === "insert" ? op.text.length === 0 : op.length === 0);

function append(ops: Op[], op: Op): void {
  const last = ops[ops.length - 1];
  if (last?.type === "insert" && op.type === "insert" && op.pos === last.pos + last.text.length) {
    ops[ops.length - 1] = { ...last, text: last.text + op.text };
  } else if (last?.type === "delete" && op.type === "delete" && op.pos === last.pos) {
    ops[ops.length - 1] = { ...last, length: last.length + op.length };
  } else if (last?.type === "delete" && op.type === "delete" && op.pos + op.length === last.pos) {
    ops[ops.length - 1] = { ...last, pos: op.pos, length: last.length + op.length };
  } else {
    ops.push(op);
  }
}

export class OTClient {
  private current: number;
  private inflight: Op[] | null = null;
  private pending: Op[] = [];
  private buffer: ServerEvent[] = [];

  constructor(
    version: number,
    private readonly send: (msg: OutgoingBatch) => void,
  ) {
    this.current = version;
  }

  get version(): number {
    return this.current;
  }

  local(ops: Op[]): void {
    const changes = ops.filter((op) => !isNoop(op));
    if (changes.length === 0) return;
    if (this.inflight) {
      for (const op of changes) append(this.pending, op);
      return;
    }
    this.inflight = changes;
    this.send({ baseVersion: this.current, ops: changes });
  }

  receive(msg: IncomingBatch): Op[] {
    if (msg.ops.length === 0) return [];
    this.enqueue({ kind: "remote", start: msg.version - msg.ops.length, version: msg.version, ops: msg.ops });
    return this.drain();
  }

  ack(version: number, opCount: number = this.inflight?.length ?? 0): Op[] {
    this.enqueue({ kind: "ack", start: version - opCount, version });
    return this.drain();
  }

  hasGap(): boolean {
    return this.buffer.length > 0;
  }

  reset(version: number): void {
    this.current = version;
    this.inflight = null;
    this.pending = [];
    this.buffer = [];
  }

  private enqueue(event: ServerEvent): void {
    const known = this.buffer.some((e) => e.kind === event.kind && e.start === event.start);
    if (!known) this.buffer.push(event);
  }

  private acknowledge(version: number): void {
    this.current = version;
    this.inflight = null;
    if (this.pending.length > 0) {
      this.inflight = this.pending;
      this.pending = [];
      this.send({ baseVersion: this.current, ops: this.inflight });
    }
  }

  private drain(): Op[] {
    const applied: Op[] = [];
    for (;;) {
      // An ack for a batch the server shrank to nothing occupies no versions, so a remote event
      // starting at the same version can be applied before it; the emptied inflight makes it safe.
      const late = this.buffer.find((e) => e.kind === "ack" && e.version === e.start && e.start < this.current);
      if (late && this.inflight?.length === 0) {
        this.buffer.splice(this.buffer.indexOf(late), 1);
        this.acknowledge(this.current);
        continue;
      }
      this.buffer = this.buffer.filter(
        (e) => e.start >= this.current && (e.kind === "remote" || this.inflight !== null),
      );
      const next =
        this.buffer.find((e) => e.kind === "ack" && e.start === this.current) ??
        this.buffer.find((e) => e.start === this.current);
      if (!next) return applied;
      this.buffer.splice(this.buffer.indexOf(next), 1);

      if (next.kind === "ack") {
        this.acknowledge(next.version);
      } else {
        let remote = next.ops;
        if (this.inflight) [remote, this.inflight] = transformPair(remote, this.inflight, true);
        [remote, this.pending] = transformPair(remote, this.pending, true);
        this.current = next.version;
        applied.push(...remote);
      }
    }
  }
}

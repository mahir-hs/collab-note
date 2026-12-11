import request from "supertest";
import { io, type Socket } from "socket.io-client";
import { apply, OTClient, type Op } from "../../src/ot";
import { int, randomOp, type Rng } from "../../src/ot/testkit";
import { prisma } from "../../src/lib/prisma";
import { bearer } from "./index";

export interface Ack {
  ok: boolean;
  error?: string;
  version?: number;
  count?: number;
  doc?: { id: string; title: string; content: string; version: number };
  users?: { id: string; username: string; color: string }[];
}

export interface PresenceEvent {
  docId: string;
  users: { id: string; username: string; color: string }[];
}

export interface OpEvent {
  docId: string;
  ops: Op[];
  version: number;
  userId: string;
}

const open: Socket[] = [];

export function connect(url: string, token?: string): Promise<Socket> {
  const socket = io(url, {
    auth: token === undefined ? {} : { token },
    forceNew: true,
    reconnection: false,
    transports: ["websocket"],
  });
  open.push(socket);
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve(socket));
    socket.once("connect_error", reject);
  });
}

export function closeSockets(): void {
  for (const socket of open.splice(0)) socket.close();
}

export function emit(socket: Socket, event: string, payload: unknown): Promise<Ack> {
  return socket.timeout(10_000).emitWithAck(event, payload);
}

export function nextEvent<T>(socket: Socket, event: string, predicate: (payload: T) => boolean = () => true): Promise<T> {
  return new Promise((resolve) => {
    const listener = (payload: T): void => {
      if (!predicate(payload)) return;
      socket.off(event, listener);
      resolve(payload);
    };
    socket.on(event, listener);
  });
}

export async function createDocument(url: string, token: string, title = "Doc"): Promise<string> {
  const res = await request(url).post("/api/v1/documents").set(bearer(token)).send({ title });
  if (res.status !== 201) throw new Error(`create document failed: ${res.status}`);
  return res.body.id;
}

export async function join(socket: Socket, docId: string): Promise<Ack> {
  const ack = await emit(socket, "doc:join", { docId });
  if (!ack.ok) throw new Error(`join failed: ${ack.error}`);
  return ack;
}

export async function readDocument(docId: string): Promise<{ content: string; version: number }> {
  return prisma.document.findUniqueOrThrow({ where: { id: docId }, select: { content: true, version: true } });
}

export class Editor {
  text: string;
  readonly errors: string[] = [];
  onChange: () => void = () => undefined;
  private readonly client: OTClient;
  private unacked = 0;

  constructor(
    private readonly socket: Socket,
    private readonly docId: string,
    doc: { content: string; version: number },
  ) {
    this.text = doc.content;
    this.client = new OTClient(doc.version, (msg) => {
      this.unacked++;
      void emit(socket, "doc:op", { docId, ...msg }).then(
        (ack) => this.handleAck(ack),
        (err: unknown) => this.fail(String(err)),
      );
    });
    socket.on("doc:op", (event: OpEvent) => {
      this.apply(this.client.receive({ ops: event.ops, version: event.version }));
      this.onChange();
    });
  }

  get version(): number {
    return this.client.version;
  }

  get idle(): boolean {
    return this.unacked === 0 && !this.client.hasGap();
  }

  edit(rng: Rng): void {
    const op = randomOp(rng, this.text);
    this.text = apply(this.text, [op]);
    this.client.local([op]);
  }

  async type(rng: Rng, edits: number, maxDelayMs: number): Promise<void> {
    for (let i = 0; i < edits; i++) {
      this.edit(rng);
      const delay = int(rng, 0, maxDelayMs);
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }

  private handleAck(ack: Ack): void {
    this.unacked--;
    if (!ack.ok || ack.version === undefined || ack.count === undefined) {
      this.fail(ack.error ?? "bad ack");
      return;
    }
    this.apply(this.client.ack(ack.version, ack.count));
    this.onChange();
  }

  private fail(message: string): void {
    this.errors.push(message);
    this.onChange();
  }

  private apply(ops: Op[]): void {
    this.text = apply(this.text, ops);
  }
}

export async function joinEditor(socket: Socket, docId: string): Promise<Editor> {
  const ack = await join(socket, docId);
  return new Editor(socket, docId, ack.doc as NonNullable<Ack["doc"]>);
}

export function settle(editors: Editor[], docId: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let running = false;
    let dirty = false;
    const check = async (): Promise<void> => {
      if (running) {
        dirty = true;
        return;
      }
      running = true;
      do {
        dirty = false;
        const failed = editors.find((e) => e.errors.length > 0);
        if (failed) return reject(new Error(failed.errors[0]));
        if (editors.every((e) => e.idle)) {
          const { version } = await readDocument(docId);
          if (editors.every((e) => e.version === version)) return resolve();
        }
      } while (dirty);
      running = false;
    };
    for (const editor of editors) editor.onChange = () => void check();
    void check();
  });
}

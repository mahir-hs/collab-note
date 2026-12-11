import { describe, expect, it } from "vitest";
import { OTClient, type OutgoingBatch } from "./client";
import { apply, diff, transformOps } from "./ops";
import { int, mulberry32, randomOp, type Rng } from "./testkit";
import type { Op } from "./types";

const ins = (pos: number, text: string): Op => ({ type: "insert", pos, text });
const del = (pos: number, length: number): Op => ({ type: "delete", pos, length });

function makeClient(version = 0) {
  const sent: OutgoingBatch[] = [];
  return { sent, client: new OTClient(version, (msg) => sent.push(msg)) };
}

describe("OTClient", () => {
  it("sends the first local edit immediately", () => {
    const { client, sent } = makeClient(4);
    client.local([ins(0, "a")]);
    expect(sent).toEqual([{ baseVersion: 4, ops: [ins(0, "a")] }]);
  });

  it("holds later edits as one pending batch and sends it on ack", () => {
    const { client, sent } = makeClient();
    client.local([ins(0, "a")]);
    client.local([ins(1, "b")]);
    client.local([ins(2, "c")]);
    client.local([del(0, 1)]);
    expect(sent).toHaveLength(1);
    expect(client.ack(1, 1)).toEqual([]);
    expect(sent).toHaveLength(2);
    expect(sent[1]).toEqual({ baseVersion: 1, ops: [ins(1, "bc"), del(0, 1)] });
    expect(client.version).toBe(1);
  });

  it("merges backspace and forward delete runs", () => {
    const { client, sent } = makeClient();
    client.local([ins(0, "x")]);
    client.local([del(5, 1)]);
    client.local([del(4, 1)]);
    client.local([del(4, 1)]);
    client.ack(1, 1);
    expect(sent[1]?.ops).toEqual([del(4, 3)]);
  });

  it("ignores empty edits", () => {
    const { client, sent } = makeClient();
    client.local([]);
    client.local([ins(0, ""), del(0, 0)]);
    expect(sent).toEqual([]);
  });

  it("applies a remote batch directly when idle", () => {
    const { client } = makeClient();
    expect(client.receive({ ops: [ins(0, "hi")], version: 1 })).toEqual([ins(0, "hi")]);
    expect(client.version).toBe(1);
  });

  it("transforms a remote batch against inflight with remote winning ties", () => {
    const { client, sent } = makeClient();
    client.local([ins(0, "L")]);
    expect(client.receive({ ops: [ins(0, "R")], version: 1 })).toEqual([ins(0, "R")]);
    expect(sent[0]?.ops).toEqual([ins(0, "L")]);
    client.ack(2, 1);
    expect(client.version).toBe(2);
  });

  it("rewrites inflight and pending against remote ops", () => {
    const { client, sent } = makeClient();
    client.local([ins(0, "L")]);
    client.local([ins(1, "M")]);
    expect(client.receive({ ops: [ins(0, "RR")], version: 1 })).toEqual([ins(0, "RR")]);
    client.ack(2, 1);
    expect(sent[1]).toEqual({ baseVersion: 2, ops: [ins(3, "M")] });
  });

  it("buffers early events and applies them once the gap closes", () => {
    const { client } = makeClient();
    expect(client.receive({ ops: [ins(1, "b")], version: 2 })).toEqual([]);
    expect(client.hasGap()).toBe(true);
    expect(client.receive({ ops: [ins(0, "a")], version: 1 })).toEqual([ins(0, "a"), ins(1, "b")]);
    expect(client.hasGap()).toBe(false);
    expect(client.version).toBe(2);
  });

  it("drops duplicate events", () => {
    const { client } = makeClient();
    client.receive({ ops: [ins(0, "a")], version: 1 });
    expect(client.receive({ ops: [ins(0, "a")], version: 1 })).toEqual([]);
    expect(client.version).toBe(1);
    expect(client.hasGap()).toBe(false);
  });

  it("buffers an ack that arrives before an earlier remote batch", () => {
    const { client } = makeClient();
    client.local([ins(0, "L")]);
    expect(client.ack(2, 1)).toEqual([]);
    expect(client.hasGap()).toBe(true);
    expect(client.receive({ ops: [ins(0, "R")], version: 1 })).toEqual([ins(0, "R")]);
    expect(client.hasGap()).toBe(false);
    expect(client.version).toBe(2);
  });

  it("handles an ack for a batch the server shrank to nothing", () => {
    const { client, sent } = makeClient();
    client.local([del(0, 2)]);
    client.local([ins(0, "z")]);
    expect(client.receive({ ops: [del(0, 2)], version: 1 })).toEqual([]);
    client.ack(1, 0);
    expect(client.version).toBe(1);
    expect(sent[1]).toEqual({ baseVersion: 1, ops: [ins(0, "z")] });
  });

  it("accepts a zero-count ack that arrives after later remote events", () => {
    const { client, sent } = makeClient();
    client.local([del(0, 2)]);
    client.local([ins(0, "z")]);
    client.receive({ ops: [del(0, 2)], version: 1 });
    expect(client.receive({ ops: [ins(0, "r")], version: 2 })).toEqual([ins(0, "r")]);
    client.ack(1, 0);
    expect(client.version).toBe(2);
    expect(sent[1]).toEqual({ baseVersion: 2, ops: [ins(1, "z")] });
  });

  it("reset clears all state", () => {
    const { client, sent } = makeClient();
    client.local([ins(0, "a")]);
    client.receive({ ops: [ins(0, "x")], version: 5 });
    client.reset(9);
    expect(client.version).toBe(9);
    expect(client.hasGap()).toBe(false);
    client.local([ins(0, "b")]);
    expect(sent[1]).toEqual({ baseVersion: 9, ops: [ins(0, "b")] });
  });
});

type ServerMsg =
  | { kind: "ack"; version: number; count: number }
  | { kind: "op"; ops: Op[]; version: number };

const ALPHABET = ["a", "b", "c", "\u{1F600}", " "];

function simulate(seed: number, steps: number): void {
  const rng: Rng = mulberry32(seed);
  const initial = "start";
  let serverDoc = initial;
  const history: Op[] = [];

  const nodes = [0, 1, 2].map(() => {
    const node = {
      text: initial,
      toServer: [] as OutgoingBatch[],
      inbox: [] as ServerMsg[],
      client: undefined as unknown as OTClient,
    };
    node.client = new OTClient(0, (batch) => node.toServer.push(batch));
    return node;
  });

  const submit = (from: number, batch: OutgoingBatch): void => {
    const ops = transformOps(batch.ops, history.slice(batch.baseVersion), false);
    serverDoc = apply(serverDoc, ops);
    history.push(...ops);
    nodes.forEach((node, i) => {
      if (i === from) node.inbox.push({ kind: "ack", version: history.length, count: ops.length });
      else if (ops.length > 0) node.inbox.push({ kind: "op", ops, version: history.length });
    });
  };

  const deliver = (index: number, position: number): void => {
    const node = nodes[index]!;
    const [msg] = node.inbox.splice(position, 1);
    if (!msg) return;
    const handle = (): Op[] =>
      msg.kind === "ack" ? node.client.ack(msg.version, msg.count) : node.client.receive(msg);
    node.text = apply(node.text, handle());
    const redelivery = index === 2 && rng() < 0.15 && !(msg.kind === "ack" && msg.count === 0);
    if (redelivery) node.text = apply(node.text, handle());
  };

  const edit = (index: number): void => {
    const node = nodes[index]!;
    const ops: Op[] = [];
    let text = node.text;
    for (let n = int(rng, 1, 2); n > 0; n--) {
      const op = randomOp(rng, text, ALPHABET);
      ops.push(op);
      text = apply(text, [op]);
    }
    node.text = text;
    node.client.local(ops);
  };

  for (let step = 0; step < steps; step++) {
    const index = int(rng, 0, nodes.length - 1);
    const node = nodes[index]!;
    const roll = rng();
    if (roll < 0.4) {
      edit(index);
    } else if (roll < 0.65) {
      const batch = node.toServer.shift();
      if (batch) submit(index, batch);
    } else if (node.inbox.length > 0) {
      deliver(index, index === 0 ? int(rng, 0, node.inbox.length - 1) : 0);
    }
  }

  while (nodes.some((node) => node.toServer.length > 0 || node.inbox.length > 0)) {
    nodes.forEach((node, index) => {
      const batch = node.toServer.shift();
      if (batch) submit(index, batch);
      if (node.inbox.length > 0) deliver(index, 0);
    });
  }

  nodes.forEach((node, index) => {
    expect(node.text, `seed ${seed} client ${index}`).toBe(serverDoc);
    expect(node.client.hasGap(), `seed ${seed} client ${index} gap`).toBe(false);
    expect(node.client.version, `seed ${seed} client ${index} version`).toBe(history.length);
  });
}

describe("client/server simulation", () => {
  it("converges across many seeds with reordering and duplicates", () => {
    for (let seed = 1; seed <= 300; seed++) simulate(seed, 400);
  });

  it("converges under heavy local editing before any delivery", () => {
    for (let seed = 1000; seed < 1100; seed++) simulate(seed, 150);
  });

  it("converges when text is replaced through diff", () => {
    const { client, sent } = makeClient();
    const before = "hello \u{1F600} world";
    const after = "hello \u{1F601} there";
    client.local(diff(before, after));
    expect(apply(before, sent[0]!.ops)).toBe(after);
  });
});

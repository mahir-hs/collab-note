import { apply } from "./ops";
import type { Op } from "./types";

export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (rng: Rng, min: number, max: number): number => min + Math.floor(rng() * (max - min + 1));

export function randomText(rng: Rng, minLength: number, maxLength: number, alphabet = ["a", "b", "c"]): string {
  let text = "";
  for (let i = int(rng, minLength, maxLength); i > 0; i--) text += alphabet[int(rng, 0, alphabet.length - 1)];
  return text;
}

export function randomOp(rng: Rng, doc: string, alphabet?: string[]): Op {
  if (doc.length === 0 || rng() < 0.5) {
    return { type: "insert", pos: int(rng, 0, doc.length), text: randomText(rng, 1, 3, alphabet) };
  }
  const pos = int(rng, 0, doc.length - 1);
  return { type: "delete", pos, length: int(rng, 1, Math.min(4, doc.length - pos)) };
}

export function randomOps(rng: Rng, doc: string, count: number, alphabet?: string[]): Op[] {
  const ops: Op[] = [];
  let current = doc;
  for (let i = 0; i < count; i++) {
    const op = randomOp(rng, current, alphabet);
    ops.push(op);
    current = apply(current, [op]);
  }
  return ops;
}

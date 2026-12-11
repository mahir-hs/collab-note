import type { Op } from "./types";

function outOfBounds(op: Op, length: number): RangeError {
  return new RangeError(`${op.type} at ${op.pos} is out of bounds for a document of length ${length}`);
}

export function apply(doc: string, ops: Op[]): string {
  let out = doc;
  for (const op of ops) {
    if (!Number.isInteger(op.pos) || op.pos < 0) throw outOfBounds(op, out.length);
    if (op.type === "insert") {
      if (op.pos > out.length) throw outOfBounds(op, out.length);
      out = out.slice(0, op.pos) + op.text + out.slice(op.pos);
    } else {
      if (!Number.isInteger(op.length) || op.length < 0 || op.pos + op.length > out.length) {
        throw outOfBounds(op, out.length);
      }
      out = out.slice(0, op.pos) + out.slice(op.pos + op.length);
    }
  }
  return out;
}

export function transform(op: Op, against: Op, opWins: boolean): Op[] {
  if (op.type === "insert") {
    if (against.type === "insert") {
      const shifted = op.pos > against.pos || (op.pos === against.pos && !opWins);
      return [shifted ? { ...op, pos: op.pos + against.text.length } : op];
    }
    if (op.pos <= against.pos) return [op];
    return [{ ...op, pos: Math.max(against.pos, op.pos - against.length) }];
  }

  if (against.type === "insert") {
    const end = op.pos + op.length;
    if (against.pos <= op.pos) return [{ ...op, pos: op.pos + against.text.length }];
    if (against.pos >= end) return [op];
    const head = against.pos - op.pos;
    return [
      { type: "delete", pos: op.pos, length: head },
      { type: "delete", pos: op.pos + against.text.length, length: op.length - head },
    ];
  }

  const opEnd = op.pos + op.length;
  const againstEnd = against.pos + against.length;
  const overlap = Math.max(0, Math.min(opEnd, againstEnd) - Math.max(op.pos, against.pos));
  const length = op.length - overlap;
  if (length === 0) return [];
  const pos = op.pos >= againstEnd ? op.pos - against.length : Math.min(op.pos, against.pos);
  return [{ type: "delete", pos, length }];
}

export function transformPair(a: Op[], b: Op[], aWins: boolean): [Op[], Op[]] {
  const [x] = a;
  const [y] = b;
  if (!x || !y) return [a, b];
  if (a.length === 1 && b.length === 1) return [transform(x, y, aWins), transform(y, x, !aWins)];

  if (a.length > 1) {
    const out: Op[] = [];
    let against = b;
    for (const op of a) {
      const [done, next] = transformPair([op], against, aWins);
      for (const item of done) out.push(item);
      against = next;
    }
    return [out, against];
  }

  const out: Op[] = [];
  let current = a;
  for (const op of b) {
    const [next, done] = transformPair(current, [op], aWins);
    for (const item of done) out.push(item);
    current = next;
  }
  return [current, out];
}

export function transformOps(ops: Op[], against: Op[], opsWin: boolean): Op[] {
  return transformPair(ops, against, opsWin)[0];
}

export function transformIndex(index: number, ops: Op[]): number {
  let result = index;
  for (const op of ops) {
    if (op.type === "insert") {
      if (op.pos <= result) result += op.text.length;
    } else if (op.pos < result) {
      result = Math.max(op.pos, result - op.length);
    }
  }
  return result;
}

const isHighSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

export function diff(before: string, after: string): Op[] {
  const shortest = Math.min(before.length, after.length);

  let start = 0;
  while (start < shortest && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  if (start > 0 && isHighSurrogate(before.charCodeAt(start - 1))) start--;

  let end = 0;
  while (
    end < shortest - start &&
    before.charCodeAt(before.length - 1 - end) === after.charCodeAt(after.length - 1 - end)
  ) {
    end++;
  }
  if (end > 0 && isLowSurrogate(before.charCodeAt(before.length - end))) end--;

  const ops: Op[] = [];
  const removed = before.length - start - end;
  if (removed > 0) ops.push({ type: "delete", pos: start, length: removed });
  const added = after.slice(start, after.length - end);
  if (added.length > 0) ops.push({ type: "insert", pos: start, text: added });
  return ops;
}

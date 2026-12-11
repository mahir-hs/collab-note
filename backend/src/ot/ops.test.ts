import { describe, expect, it } from "vitest";
import { apply, diff, transform, transformIndex, transformOps } from "./ops";
import { int, mulberry32, randomOp, randomOps, randomText } from "./testkit";
import type { Op } from "./types";

const ins = (pos: number, text: string): Op => ({ type: "insert", pos, text });
const del = (pos: number, length: number): Op => ({ type: "delete", pos, length });

const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

describe("apply", () => {
  it("applies ops in order", () => {
    expect(apply("hello", [ins(5, " world"), del(0, 1), ins(0, "J")])).toBe("Jello world");
  });

  it("returns the document unchanged for no ops", () => {
    expect(apply("abc", [])).toBe("abc");
  });

  it("throws RangeError when out of bounds", () => {
    expect(() => apply("abc", [ins(4, "x")])).toThrow(RangeError);
    expect(() => apply("abc", [ins(-1, "x")])).toThrow(RangeError);
    expect(() => apply("abc", [del(2, 2)])).toThrow(RangeError);
    expect(() => apply("abc", [del(0, -1)])).toThrow(RangeError);
    expect(() => apply("abc", [del(0.5, 1)])).toThrow(RangeError);
  });

  it("checks bounds against the evolving document", () => {
    expect(() => apply("ab", [del(0, 2), del(0, 1)])).toThrow(RangeError);
  });
});

describe("transform insert against insert", () => {
  it("keeps an insert before the other", () => {
    expect(transform(ins(2, "x"), ins(5, "yy"), false)).toEqual([ins(2, "x")]);
  });

  it("shifts an insert after the other", () => {
    expect(transform(ins(5, "x"), ins(2, "yy"), false)).toEqual([ins(7, "x")]);
  });

  it("puts the winner first on a tie", () => {
    expect(transform(ins(3, "x"), ins(3, "yy"), true)).toEqual([ins(3, "x")]);
    expect(transform(ins(3, "x"), ins(3, "yy"), false)).toEqual([ins(5, "x")]);
  });
});

describe("transform insert against delete", () => {
  it("keeps an insert before or at the start of the deleted range", () => {
    expect(transform(ins(1, "x"), del(2, 3), false)).toEqual([ins(1, "x")]);
    expect(transform(ins(2, "x"), del(2, 3), false)).toEqual([ins(2, "x")]);
  });

  it("moves an insert inside the range to its start", () => {
    expect(transform(ins(3, "x"), del(2, 3), false)).toEqual([ins(2, "x")]);
    expect(transform(ins(4, "x"), del(2, 3), true)).toEqual([ins(2, "x")]);
  });

  it("moves an insert at the end boundary to the start of the range", () => {
    expect(transform(ins(5, "x"), del(2, 3), false)).toEqual([ins(2, "x")]);
  });

  it("shifts an insert past the range left by its length", () => {
    expect(transform(ins(7, "x"), del(2, 3), false)).toEqual([ins(4, "x")]);
  });
});

describe("transform delete against insert", () => {
  it("shifts a delete when the insert is before it", () => {
    expect(transform(del(5, 2), ins(1, "abc"), false)).toEqual([del(8, 2)]);
  });

  it("keeps the insert outside the range at the start boundary", () => {
    expect(transform(del(2, 3), ins(2, "zz"), false)).toEqual([del(4, 3)]);
  });

  it("is unaffected by an insert at the end boundary or after", () => {
    expect(transform(del(2, 3), ins(5, "zz"), false)).toEqual([del(2, 3)]);
    expect(transform(del(2, 3), ins(9, "zz"), false)).toEqual([del(2, 3)]);
  });

  it("splits around an insert inside the range so the insert survives", () => {
    expect(transform(del(2, 3), ins(3, "zz"), false)).toEqual([del(2, 1), del(4, 2)]);
    expect(apply(apply("abcdefg", [ins(3, "ZZ")]), transform(del(2, 3), ins(3, "ZZ"), false))).toBe("abZZfg");
  });
});

describe("transform delete against delete", () => {
  it("shifts left when the other delete is before", () => {
    expect(transform(del(2, 3), del(0, 1), false)).toEqual([del(1, 3)]);
  });

  it("is unaffected by a later delete, including one touching the end", () => {
    expect(transform(del(2, 3), del(5, 2), false)).toEqual([del(2, 3)]);
    expect(transform(del(2, 3), del(9, 2), false)).toEqual([del(2, 3)]);
  });

  it("vanishes when identical or fully covered", () => {
    expect(transform(del(2, 3), del(2, 3), false)).toEqual([]);
    expect(transform(del(2, 3), del(1, 6), false)).toEqual([]);
    expect(transform(del(2, 3), del(2, 5), false)).toEqual([]);
    expect(transform(del(2, 3), del(0, 5), false)).toEqual([]);
  });

  it("shrinks when the other delete covers the tail", () => {
    expect(transform(del(2, 3), del(3, 5), false)).toEqual([del(2, 1)]);
  });

  it("shrinks and moves when the other delete covers the head", () => {
    expect(transform(del(2, 3), del(0, 3), false)).toEqual([del(0, 2)]);
  });

  it("shrinks when the other delete is strictly inside", () => {
    expect(transform(del(2, 4), del(3, 1), false)).toEqual([del(2, 3)]);
  });

  it("is unaffected by an adjacent earlier delete beyond its start", () => {
    expect(transform(del(3, 2), del(1, 2), false)).toEqual([del(1, 2)]);
  });
});

describe("TP1 convergence", () => {
  it("holds for single ops over random documents", () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 20000; i++) {
      const doc = randomText(rng, 0, 8);
      const a = randomOp(rng, doc);
      const b = randomOp(rng, doc);
      const left = apply(apply(doc, [a]), transform(b, a, false));
      const right = apply(apply(doc, [b]), transform(a, b, true));
      expect(left, JSON.stringify({ doc, a, b })).toBe(right);
    }
  });

  it("holds for op lists on both sides", () => {
    const rng = mulberry32(2);
    for (let i = 0; i < 5000; i++) {
      const doc = randomText(rng, 0, 10);
      const a = randomOps(rng, doc, int(rng, 0, 4));
      const b = randomOps(rng, doc, int(rng, 0, 4));
      const left = apply(apply(doc, a), transformOps(b, a, false));
      const right = apply(apply(doc, b), transformOps(a, b, true));
      expect(left, JSON.stringify({ doc, a, b })).toBe(right);
    }
  });
});

describe("transformOps", () => {
  it("returns the ops unchanged when there is nothing to transform against", () => {
    expect(transformOps([ins(1, "x")], [], false)).toEqual([ins(1, "x")]);
    expect(transformOps([], [ins(1, "x")], false)).toEqual([]);
  });

  it("transforms each op against the evolving list", () => {
    expect(transformOps([ins(0, "a"), ins(1, "b")], [ins(0, "X")], false)).toEqual([ins(1, "a"), ins(2, "b")]);
  });

  it("handles an op that splits against a list", () => {
    const result = transformOps([del(0, 6)], [ins(2, "XX"), ins(4, "Y")], false);
    expect(apply(apply("abcdef", [ins(2, "XX"), ins(4, "Y")]), result)).toBe("XXY");
  });
});

describe("long history", () => {
  it.each([5000, 20000])("transforms one op against %i history ops without recursing per element", (n) => {
    const history = randomOps(mulberry32(n), "", n, ["a"]);
    const start = Date.now();
    const result = transformOps([ins(0, "x")], history, false);
    expect(result.length).toBeGreaterThan(0);
    expect(Date.now() - start).toBeLessThan(2000);
  });
});

describe("transformIndex", () => {
  it("moves right for inserts at or before the index", () => {
    expect(transformIndex(5, [ins(2, "ab")])).toBe(7);
    expect(transformIndex(5, [ins(5, "ab")])).toBe(7);
  });

  it("ignores inserts after the index", () => {
    expect(transformIndex(5, [ins(6, "ab")])).toBe(5);
  });

  it("moves left for deletes before the index", () => {
    expect(transformIndex(5, [del(1, 2)])).toBe(3);
  });

  it("clamps to the start of a delete that contains the index", () => {
    expect(transformIndex(5, [del(3, 10)])).toBe(3);
  });

  it("ignores deletes at or after the index", () => {
    expect(transformIndex(5, [del(5, 2)])).toBe(5);
    expect(transformIndex(5, [del(7, 2)])).toBe(5);
  });

  it("applies ops in sequence", () => {
    expect(transformIndex(5, [del(0, 2), ins(0, "abcd")])).toBe(7);
  });
});

describe("diff", () => {
  it("returns nothing for equal strings", () => {
    expect(diff("same", "same")).toEqual([]);
    expect(diff("", "")).toEqual([]);
  });

  it("returns a single insert or delete when possible", () => {
    expect(diff("helo", "hello")).toEqual([ins(3, "l")]);
    expect(diff("hello", "helo")).toEqual([del(3, 1)]);
  });

  it("returns a delete then an insert for replacements", () => {
    expect(diff("abcde", "aXYe")).toEqual([del(1, 3), ins(1, "XY")]);
  });

  it("handles empty strings", () => {
    expect(diff("", "abc")).toEqual([ins(0, "abc")]);
    expect(diff("abc", "")).toEqual([del(0, 3)]);
  });

  it("handles repeated characters", () => {
    expect(apply("aaaa", diff("aaaa", "aaaaaa"))).toBe("aaaaaa");
    expect(diff("aaaa", "aa")).toHaveLength(1);
  });

  it("never splits a surrogate pair", () => {
    for (const op of diff("a\u{1F600}b", "a\u{1F601}b")) {
      if (op.type === "insert") expect(op.text).toBe("\u{1F601}");
      else expect(op.length).toBe(2);
    }
    expect(diff("\u{1F600}", "\u{1F601}")).toEqual([del(0, 2), ins(0, "\u{1F601}")]);
  });

  it("round-trips random strings, including emoji", () => {
    const rng = mulberry32(3);
    const alphabet = ["a", "b", "\u{1F600}", "\u{1F601}", "Ã©", " "];
    for (let i = 0; i < 20000; i++) {
      const before = randomText(rng, 0, 8, alphabet);
      const after = randomText(rng, 0, 8, alphabet);
      const ops = diff(before, after);
      expect(ops.length).toBeLessThanOrEqual(2);
      expect(apply(before, ops), JSON.stringify({ before, after })).toBe(after);
      for (const op of ops) {
        const text = op.type === "insert" ? op.text : before.slice(op.pos, op.pos + op.length);
        expect(text).not.toMatch(LONE_SURROGATE);
      }
    }
  });
});

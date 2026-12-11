import { describe, expect, it } from "vitest";
import { opPayloadSchema } from "./applyOps";

const docId = "00000000-0000-4000-8000-000000000000";
const withText = (text: string) => ({ docId, baseVersion: 0, ops: [{ type: "insert", pos: 0, text }] });

describe("opPayloadSchema insert text", () => {
  it.each([["plain"], ["emoji \u{1F600} ok"], ["tab\tnewline\n"]])("accepts %j", (text) => {
    expect(opPayloadSchema.safeParse(withText(text)).success).toBe(true);
  });

  it("rejects U+0000", () => {
    expect(opPayloadSchema.safeParse(withText("a\u0000b")).success).toBe(false);
  });

  it.each([["\ud83d"], ["x\ud83dy"], ["\ude00"], ["\ude00\ud83d"]])("rejects lone surrogate %j", (text) => {
    expect(opPayloadSchema.safeParse(withText(text)).success).toBe(false);
  });
});


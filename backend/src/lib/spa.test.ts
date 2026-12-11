import { describe, expect, it } from "vitest";
import { servesIndex } from "./spa";

describe("servesIndex", () => {
  it.each(["/", "/doc/abc", "/some/route"])("serves index.html for %s", (p) => {
    expect(servesIndex(p)).toBe(true);
  });

  it.each(["/assets/missing.js", "/favicon.ico", "/a/b.css", "/api/v1/x", "/health", "/socket.io/"])(
    "does not serve index.html for %s",
    (p) => {
      expect(servesIndex(p)).toBe(false);
    },
  );
});


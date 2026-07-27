import { describe, expect, it } from "vitest";
import { displayName, safeText } from "./types.js";

describe("untrusted display text", () => {
  it("removes terminal control characters and line breaks", () => {
    expect(safeText("player\u001b[2J\nname\u0000")).toBe("player [2J name");
    expect(displayName("bad\u001b]0;title\u0007name")).not.toMatch(/[\u0000-\u001f\u007f-\u009f]/);
  });
});

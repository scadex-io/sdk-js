import { describe, expect, it } from "vitest";
import { isShelved } from "./index.js";

describe("isShelved", () => {
  const now = 1_000_000;

  it.each([
    ["until later", now + 1, true],
    ["until a long time from now", now + 86_400_000, true],
    ["until exactly now, which has run out", now, false],
    ["until a moment ago", now - 1, false],
    ["until 0", 0, false],
  ])("an alarm shelved %s", (_label, shelvedUntil, expected) => {
    expect(isShelved({ shelvedUntil }, now)).toBe(expected);
  });

  it("is not shelved when there is no end time, however the gateway leaves it out", () => {
    expect(isShelved({}, now)).toBe(false);
    expect(isShelved({ shelvedUntil: null }, now)).toBe(false);
    expect(isShelved({ shelvedUntil: undefined }, now)).toBe(false);
  });

  it("reads the clock when no time is given", () => {
    expect(isShelved({ shelvedUntil: Date.now() + 60_000 })).toBe(true);
    expect(isShelved({ shelvedUntil: Date.now() - 60_000 })).toBe(false);
  });
});

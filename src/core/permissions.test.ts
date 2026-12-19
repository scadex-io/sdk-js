import { describe, expect, it } from "vitest";
import { can, covers, isUnrestricted, type Permissions } from "./permissions.js";

const held = (allow: string[], deny: string[] = []): Permissions[string] => ({ everywhere: allow.includes("") && deny.length === 0, allow, deny });

describe("covers", () => {
  it.each([
    ["everywhere covers any path", "", "[Plant]A.B", true],
    ["everywhere covers a path with no provider", "", "A.B", true],
    ["a provider covers its own paths", "[Plant]", "[Plant]A.B", true],
    ["a provider covers its own top", "[Plant]", "[Plant]", true],
    ["a provider does not cover another's", "[Plant]", "[Other]A.B", false],
    ["a provider does not cover a path that names none", "[Plant]", "A.B", false],
    ["a provider named like another's start is not it", "[Plant]", "[Plant2]A", false],
    ["a node covers itself", "[Plant]Line A.Tank", "[Plant]Line A.Tank", true],
    ["a node covers what is below it", "[Plant]Line A.Tank", "[Plant]Line A.Tank.Level", true],
    ["a node does not cover a sibling that starts the same", "[Plant]Line A.Tank", "[Plant]Line A.Tanks", false],
    ["a node does not cover its parent", "[Plant]Line A.Tank", "[Plant]Line A", false],
    ["a node in one provider is not the same node in another", "[Plant]Line A", "[Other]Line A.Tank", false],
    ["the system provider reads the same in any case", "[system]", "[System]x", true],
  ])("%s", (_label, scope, path, expected) => {
    expect(covers(scope, path)).toBe(expected);
  });
});

describe("can", () => {
  it("refuses what is not held, with or without a path", () => {
    expect(can({}, "tag.write")).toBe(false);
    expect(can({}, "tag.write", "[Plant]A")).toBe(false);
  });

  it("refuses everything when nothing is known about the person", () => {
    expect(can(null, "tag.write")).toBe(false);
    expect(can(undefined, "tag.write", "[Plant]A")).toBe(false);
  });

  it("holds a capability without a path when it is allowed anywhere", () => {
    expect(can({ "tag.write": held(["[Plant]Line A"]) }, "tag.write")).toBe(true);
  });

  it("does not hold it without a path when it is refused everywhere", () => {
    expect(can({ "tag.write": held([""], [""]) }, "tag.write")).toBe(false);
  });

  it("still holds it without a path when only some of it is refused", () => {
    expect(can({ "tag.write": held([""], ["[Plant]Line A.Safety"]) }, "tag.write")).toBe(true);
  });

  it("allows a path an allow covers and refuses one nothing allows", () => {
    const permissions = { "tag.write": held(["[Plant]Line A"]) };

    expect(can(permissions, "tag.write", "[Plant]Line A.Pump.Run")).toBe(true);
    expect(can(permissions, "tag.write", "[Plant]Line B.Pump.Run")).toBe(false);
  });

  it("lets a deny win over an allow that covers more", () => {
    const permissions = { "tag.write": held([""], ["[Plant]Line A.Safety"]) };

    expect(can(permissions, "tag.write", "[Plant]Line A.Pump")).toBe(true);
    expect(can(permissions, "tag.write", "[Plant]Line A.Safety")).toBe(false);
    expect(can(permissions, "tag.write", "[Plant]Line A.Safety.Trip")).toBe(false);
  });

  it("keeps a branch's deny to the branch, not to a sibling that starts the same", () => {
    const permissions = { "tag.write": held([""], ["[Plant]Tank"]) };

    expect(can(permissions, "tag.write", "[Plant]Tank")).toBe(false);
    expect(can(permissions, "tag.write", "[Plant]Tanks")).toBe(true);
  });

  it("lets a provider-wide deny refuse every path in that provider only", () => {
    const permissions = { "tag.configure": held([""], ["[Plant]"]) };

    expect(can(permissions, "tag.configure", "[Plant]A")).toBe(false);
    expect(can(permissions, "tag.configure", "[Other]A")).toBe(true);
  });

  it("asks about one capability at a time", () => {
    const permissions = { "tag.read": held([""]), "tag.write": held([""], ["[Plant]"]) };

    expect(can(permissions, "tag.read", "[Plant]A")).toBe(true);
    expect(can(permissions, "tag.write", "[Plant]A")).toBe(false);
  });
});

describe("isUnrestricted", () => {
  it("is true only when the gateway says no path can be refused", () => {
    const permissions = { "tag.read": held([""]), "tag.write": held([""], ["[Plant]"]), "alarm.view": held(["[Plant]"]) };

    expect(isUnrestricted(permissions, "tag.read")).toBe(true);
    expect(isUnrestricted(permissions, "tag.write")).toBe(false);
    expect(isUnrestricted(permissions, "alarm.view")).toBe(false);
    expect(isUnrestricted(permissions, "tag.configure")).toBe(false);
    expect(isUnrestricted(null, "tag.read")).toBe(false);
  });
});

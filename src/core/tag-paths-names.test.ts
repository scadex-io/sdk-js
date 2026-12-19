import { describe, expect, it } from "vitest";
import {
  childTagPath, isDefaultRef, isGatewayTagPath, isProviderRoot, isReservedProviderName, isSystemPath, isValidProviderName,
  leafName, localPath, normalizeProviderName, parentTagPath, parseTagInput, parseTypeInput, providerRootOf, qualifyPath,
  resolveDefaultRef, sameTypeRef, splitTagPath,
} from "./tag-paths.js";

describe("provider names", () => {
  it.each([
    ["default", true],
    ["Line_B", true],
    ["plant-2", true],
    ["system", true],
    ["x".repeat(64), true],
    ["x".repeat(65), false],
    ["", false],
    ["a b", false],
    ["a.b", false],
    ["a]b", false],
    ["~", false],
  ])("isValidProviderName(%j) is %s", (name, expected) => {
    expect(isValidProviderName(name)).toBe(expected);
  });

  it("is not valid for a name that is missing", () => {
    expect(isValidProviderName(null)).toBe(false);
    expect(isValidProviderName(undefined)).toBe(false);
  });

  it("reserves system in any case, and types only as written", () => {
    expect(["system", "System", "SYSTEM", "types"].map(isReservedProviderName)).toEqual([true, true, true, true]);
    expect(["Types", "default", "systems", ""].map(isReservedProviderName)).toEqual([false, false, false, false]);
  });

  it("writes system in lower case and every other name as given", () => {
    expect(normalizeProviderName("System")).toBe("system");
    expect(normalizeProviderName("SYSTEM")).toBe("system");
    expect(normalizeProviderName("Plant")).toBe("Plant");
    expect(normalizeProviderName("plant")).toBe("plant");
  });
});

describe("splitTagPath on paths that only look like they name a provider", () => {
  it.each([
    ["[]x", null, "[]x"],
    ["[abc", null, "[abc"],
    ["[", null, "["],
    ["[a b]x", null, "[a b]x"],
    ["Plant.[x]y", null, "Plant.[x]y"],
    ["", null, ""],
    ["[a]", "a", ""],
    ["[~]", "~", ""],
    ["[a]b]c", "a", "b]c"],
    ["[SYSTEM]x", "system", "x"],
  ])("%j", (path, provider, local) => {
    expect(splitTagPath(path)).toEqual({ provider, local });
  });

  it("does not take a name over 64 characters for a provider", () => {
    const path = `[${"x".repeat(65)}]A`;
    expect(splitTagPath(path)).toEqual({ provider: null, local: path });
  });
});

describe("reading and writing qualified paths", () => {
  it("takes the provider off and puts one on, system always in lower case", () => {
    expect(localPath("[P]A.B")).toBe("A.B");
    expect(localPath("A.B")).toBe("A.B");
    expect(localPath("[P]")).toBe("");
    expect(qualifyPath("System", "time")).toBe("[system]time");
    expect(qualifyPath("P", "A.B")).toBe("[P]A.B");
    expect(providerRootOf("SYSTEM")).toBe("[system]");
    expect(providerRootOf("P")).toBe("[P]");
  });

  it("knows a provider's top, and only that", () => {
    expect(isProviderRoot("[P]")).toBe(true);
    expect(isProviderRoot("[~]")).toBe(true);
    expect(isProviderRoot("[P]A")).toBe(false);
    expect(isProviderRoot("A")).toBe(false);
    expect(isProviderRoot("")).toBe(false);
    expect(isProviderRoot(null)).toBe(false);
    expect(isProviderRoot(undefined)).toBe(false);
  });

  it("knows the gateway's own tags in any case of the provider, and nothing that merely says so", () => {
    for (const check of [isSystemPath, isGatewayTagPath]) {
      expect(check("[system]time")).toBe(true);
      expect(check("[System]time")).toBe(true);
      expect(check("[system]")).toBe(true);
      expect(check("[default]time")).toBe(false);
      expect(check("system.time")).toBe(false);
      expect(check("")).toBe(false);
      expect(check(null)).toBe(false);
      expect(check(undefined)).toBe(false);
    }
  });

  it("names the parent and the leaf of paths without a provider as well", () => {
    expect(parentTagPath("A.B.C")).toBe("A.B");
    expect(parentTagPath("A")).toBeNull();
    expect(parentTagPath("")).toBeNull();
    expect(leafName("A.B.C")).toBe("C");
    expect(leafName("A")).toBe("A");
    expect(leafName("[P]A.B")).toBe("B");
    expect(leafName("[P]")).toBe("P");
    expect(leafName("")).toBe("");
  });

  it("makes a child path under nothing, a folder or a provider's top", () => {
    expect(childTagPath(null, "X")).toBe("X");
    expect(childTagPath(undefined, "X")).toBe("X");
    expect(childTagPath("", "X")).toBe("X");
    expect(childTagPath("A", "X")).toBe("A.X");
    expect(childTagPath("[P]", "X")).toBe("[P]X");
    expect(childTagPath("[P]A.B", "X")).toBe("[P]A.B.X");
  });
});

describe("the gateway's default provider", () => {
  it("recognises a reference to it, and follows the default when asked where it points now", () => {
    expect(isDefaultRef("[~]A")).toBe(true);
    expect(isDefaultRef("[~]")).toBe(true);
    expect(isDefaultRef("[default]A")).toBe(false);
    expect(isDefaultRef("A")).toBe(false);
    expect(isDefaultRef(null)).toBe(false);
    expect(resolveDefaultRef("[~]A.B", "Main")).toBe("[Main]A.B");
    expect(resolveDefaultRef("[~]", "Main")).toBe("[Main]");
  });

  it("leaves a path that is not a reference as it is", () => {
    expect(resolveDefaultRef("[P]A", "Main")).toBe("[P]A");
    expect(resolveDefaultRef("A", "Main")).toBe("A");
    expect(resolveDefaultRef("", "Main")).toBe("");
  });
});

describe("parseTagInput", () => {
  it.each([
    ["Plant.Tank", "[Main]Plant.Tank"],
    ["  Plant.Tank  ", "[Main]Plant.Tank"],
    ["[Other]Plant.Tank", "[Other]Plant.Tank"],
    ["[System]time", "[system]time"],
    ["[~]Plant.Tank", "[Main]Plant.Tank"],
  ])("reads %j in the default provider as %j", (text, stored) => {
    expect(parseTagInput(text, "Main")).toBe(stored);
  });

  it.each([
    ["Plant.Tank", "[~]Plant.Tank"],
    ["[~]Plant.Tank", "[~]Plant.Tank"],
    ["[Other]Plant.Tank", "[Other]Plant.Tank"],
  ])("keeps a reference to the default following it: %j is stored as %j", (text, stored) => {
    expect(parseTagInput(text, "Main", { reference: true })).toBe(stored);
  });

  it.each(["", "   ", "./Speed", "../Speed", ".", ".."])("returns %j without a provider, since there is none to name", text => {
    expect(parseTagInput(text, "Main")).toBe(text.trim());
    expect(parseTagInput(text, "Main", { reference: true })).toBe(text.trim());
  });
});

describe("parseTypeInput and sameTypeRef", () => {
  it("puts a type in its owner's provider unless it names one", () => {
    expect(parseTypeInput("Motor", "P")).toBe("[P]Motor");
    expect(parseTypeInput("  Motor ", "P")).toBe("[P]Motor");
    expect(parseTypeInput("[Q]Motor", "P")).toBe("[Q]Motor");
    expect(parseTypeInput("[System]dtl", "P")).toBe("[system]dtl");
    expect(parseTypeInput("   ", "P")).toBe("");
  });

  it("leaves [~] for the gateway to name when the default is not known", () => {
    expect(parseTypeInput("[~]Motor", "P", "Main")).toBe("[Main]Motor");
    expect(parseTypeInput("[~]Motor", "P")).toBe("[~]Motor");
  });

  it("compares type references as they would be stored", () => {
    expect(sameTypeRef("Motor", "[P]Motor", "P")).toBe(true);
    expect(sameTypeRef("[P]Motor", "[P]Motor", "Q")).toBe(true);
    expect(sameTypeRef("Motor", "[P]Motor", "Q")).toBe(false);
    expect(sameTypeRef("Motor", "Valve", "P")).toBe(false);
  });

  it("never says an empty or missing reference is the same as anything", () => {
    expect(sameTypeRef(null, "Motor", "P")).toBe(false);
    expect(sameTypeRef("Motor", undefined, "P")).toBe(false);
    expect(sameTypeRef("", "", "P")).toBe(false);
    expect(sameTypeRef(null, null, "P")).toBe(false);
  });
});

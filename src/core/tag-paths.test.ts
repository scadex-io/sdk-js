import { describe, expect, it } from "vitest";
import { resolveRelativePath, buildBuiltins } from "./index.js";
import {
  childTagPath, isDefaultRef, isGatewayTagPath, isReservedProviderName, leafName, parentTagPath,
  parseTagInput, parseTypeInput, providerOfPath, resolveDefaultRef, sameTypeRef, splitTagPath,
} from "./tag-paths.js";

describe("tag paths with providers", () => {
  it("splits a provider off a path, system in any case", () => {
    expect(splitTagPath("[Line_B]A.B")).toEqual({ provider: "Line_B", local: "A.B" });
    expect(splitTagPath("[System]time")).toEqual({ provider: "system", local: "time" });
    expect(splitTagPath("A.B")).toEqual({ provider: null, local: "A.B" });
    expect(splitTagPath("[a b]x")).toEqual({ provider: null, local: "[a b]x" });
    expect(providerOfPath("[default]A")).toBe("default");
    expect(providerOfPath("A")).toBeNull();
  });

  it("knows a provider's top as the parent of its top-level tags", () => {
    expect(parentTagPath("[P]A.B")).toBe("[P]A");
    expect(parentTagPath("[P]A")).toBe("[P]");
    expect(parentTagPath("[P]")).toBeNull();
    expect(parentTagPath("[default]Csw.Motor")).toBe("[default]Csw");
    expect(leafName("[P]A")).toBe("A");
    expect(leafName("[system]")).toBe("system");
    expect(childTagPath("[P]", "X")).toBe("[P]X");
    expect(childTagPath("[P]A", "X")).toBe("[P]A.X");
  });

  it("reads [~] as the gateway's default provider, whichever it is when used", () => {
    expect(splitTagPath("[~]A.B")).toEqual({ provider: "~", local: "A.B" });
    expect(isDefaultRef("[~]A")).toBe(true);
    expect(isDefaultRef("[~]")).toBe(true);
    expect(isDefaultRef("[default]A")).toBe(false);
    expect(resolveDefaultRef("[~]A.B", "Plant")).toBe("[Plant]A.B");
    expect(resolveDefaultRef("[~]", "Plant")).toBe("[Plant]");
    expect(resolveDefaultRef("[default]A", "Plant")).toBe("[default]A");
    expect(parentTagPath("[~]A.B")).toBe("[~]A");
    expect(leafName("[~]A.B")).toBe("B");
  });

  it("reads typed tag paths in the gateway's default provider", () => {
    expect(parseTagInput("A.B", "default")).toBe("[default]A.B");
    expect(parseTagInput("A.B", "Plant")).toBe("[Plant]A.B");
    expect(parseTagInput("[SYSTEM]time", "default")).toBe("[system]time");
    expect(parseTagInput("[Acme]A", "default")).toBe("[Acme]A");
    expect(parseTagInput("../X", "default")).toBe("../X");
    expect(parseTagInput("  ", "default")).toBe("");
    expect(parseTagInput("[~]A", "Plant")).toBe("[Plant]A");
  });

  it("writes a reference typed without a provider as [~], and keeps [~] as written", () => {
    expect(parseTagInput("A.B", "Plant", { reference: true })).toBe("[~]A.B");
    expect(parseTagInput("[~]A.B", "Plant", { reference: true })).toBe("[~]A.B");
    expect(parseTagInput("[default]A.B", "Plant", { reference: true })).toBe("[default]A.B");
    expect(parseTagInput("[System]time", "Plant", { reference: true })).toBe("[system]time");
    expect(parseTagInput("./X", "Plant", { reference: true })).toBe("./X");
  });

  it("reads typed types in their owner's provider", () => {
    expect(parseTypeInput("Motor", "Acme")).toBe("[Acme]Motor");
    expect(parseTypeInput("Csw.Motor", "Acme")).toBe("[Acme]Csw.Motor");
    expect(parseTypeInput("[default]Csw.Motor", "Acme")).toBe("[default]Csw.Motor");
    expect(parseTypeInput("[System]dtl", "Acme")).toBe("[system]dtl");
    expect(parseTypeInput("[~]Motor", "Acme", "Plant")).toBe("[Plant]Motor");
    expect(parseTypeInput("[~]Motor", "Acme")).toBe("[~]Motor");
    expect(sameTypeRef("Motor", "[x]Motor", "x")).toBe(true);
    expect(sameTypeRef("[default]Motor", "[x]Motor", "x")).toBe(false);
  });

  it("keeps System's tags and its types apart by tree, not by path", () => {
    expect(isGatewayTagPath("[system]performance.cpu")).toBe(true);
    expect(isGatewayTagPath("[default]A")).toBe(false);
    expect(isReservedProviderName("System")).toBe(true);
    expect(isReservedProviderName("types")).toBe(true);
    expect(isReservedProviderName("default")).toBe(false);
  });

  it("never lets a relative path climb out of its provider", () => {
    expect(resolveRelativePath("../X", "[P]A.B")).toBe("[P]A.X");
    expect(resolveRelativePath("./X", "[P]")).toBe("[P]X");
    expect(resolveRelativePath("../../../X", "[P]A.B")).toBe("../../../X");
    expect(resolveRelativePath("[default]Y", "[P]A")).toBe("[default]Y");
    expect(resolveRelativePath("[System]time", "[P]A")).toBe("[system]time");
    expect(resolveRelativePath("Y", "[P]A", "Plant")).toBe("[Plant]Y");
    expect(resolveRelativePath("Y", "[P]A")).toBe("Y");
    expect(resolveRelativePath("[~]Y", "[P]A", "Plant")).toBe("[~]Y");
    expect(buildBuiltins("[P]Area.M1").InstanceName).toBe("M1");
    expect(buildBuiltins("[P]M1").InstanceParent).toBe("[P]");
  });
});

import { describe, expect, it } from "vitest";
import type { UdtMember } from "../types/index.js";
import {
  descendantTypePaths, effectiveMembers, effectiveParameters, scriptParamKind, scriptParamValue, scriptParamValues, typeIsOrExtends,
} from "./udt-types.js";

const link = (id: string, path: string, parentTypeId: string | null = null) => ({ id, path, parentTypeId });

describe("effectiveMembers and effectiveParameters", () => {
  const own = [{ memberPath: "A", kind: "opcua" }] as UdtMember[];
  const merged = [{ memberPath: "A", kind: "opcua" }, { memberPath: "B", kind: "opcua" }] as UdtMember[];

  it("read what the type holds when nothing was merged in, and the merged rows when something was", () => {
    expect(effectiveMembers({ members: own })).toBe(own);
    expect(effectiveMembers({ members: own, effectiveMembers: null as never })).toBe(own);
    expect(effectiveMembers({ members: own, effectiveMembers: merged })).toBe(merged);
    expect(effectiveParameters({ parameters: [] })).toEqual([]);
  });

  it("take a merged list that is empty as the answer, not as a missing one", () => {
    expect(effectiveMembers({ members: own, effectiveMembers: [] })).toEqual([]);
  });
});

describe("typeIsOrExtends and descendantTypePaths", () => {
  const all = [
    link("1", "[P]Device"),
    link("2", "[P]Motor", "1"),
    link("3", "[P]Pump", "2"),
    link("4", "[P]Valve", "1"),
    link("5", "[P]Other"),
  ];

  it("says a type is its own ancestor, and the ones it extends through others", () => {
    expect(typeIsOrExtends(all[2]!, "[P]Pump", all)).toBe(true);
    expect(typeIsOrExtends(all[2]!, "[P]Motor", all)).toBe(true);
    expect(typeIsOrExtends(all[2]!, "[P]Device", all)).toBe(true);
  });

  it("says no for a type it does not extend, a sibling, or a descendant", () => {
    expect(typeIsOrExtends(all[2]!, "[P]Valve", all)).toBe(false);
    expect(typeIsOrExtends(all[2]!, "[P]Other", all)).toBe(false);
    expect(typeIsOrExtends(all[0]!, "[P]Pump", all)).toBe(false);
  });

  it("stops at a parent that does not exist, and at a loop", () => {
    expect(typeIsOrExtends(link("9", "[P]Orphan", "missing"), "[P]Device", all)).toBe(false);
    const loop = [link("a", "[P]A", "b"), link("b", "[P]B", "a")];
    expect(typeIsOrExtends(loop[0]!, "[P]C", loop)).toBe(false);
    expect(typeIsOrExtends(loop[0]!, "[P]B", loop)).toBe(true);
  });

  it("lists every type that extends one, directly or not, and never the type itself", () => {
    expect([...descendantTypePaths("[P]Device", all)].sort()).toEqual(["[P]Motor", "[P]Pump", "[P]Valve"]);
    expect([...descendantTypePaths("[P]Motor", all)]).toEqual(["[P]Pump"]);
    expect(descendantTypePaths("[P]Pump", all).size).toBe(0);
    expect(descendantTypePaths("[P]Unknown", all).size).toBe(0);
  });

  it("finishes for types that extend each other", () => {
    const loop = [link("a", "[P]A", "b"), link("b", "[P]B", "a")];

    expect([...descendantTypePaths("[P]A", loop)]).toEqual(["[P]B"]);
  });
});

describe("scriptParamKind", () => {
  it.each([
    ["Integer", "number"], ["int", "number"], ["LONG", "number"], ["Float", "number"], ["double", "number"], ["Number", "number"], ["real", "number"],
    [" Integer ", "number"],
    ["Boolean", "boolean"], ["bool", "boolean"],
    ["String", "string"], ["OPC-UA Server", "string"], ["MQTT Broker", "string"], ["", "string"], [null, "string"], [undefined, "string"], ["Datetime", "string"],
  ])("%j is read as %s", (dataType, kind) => {
    expect(scriptParamKind(dataType)).toBe(kind);
  });
});

describe("scriptParamValue", () => {
  const names: Record<string, string> = { "srv-1": "PLC_Line1" };
  const name = (id: string) => names[id];

  it.each([
    ["Integer", "42", 42],
    ["Integer", " 12 ", 12],
    ["Integer", "+7", 7],
    ["Integer", "-3", -3],
    ["int", "0", 0],
    ["Long", "007", 7],
    ["Integer", "3.5", "3.5"],
    ["Integer", "1e3", "1e3"],
    ["Integer", "", ""],
    ["Integer", "abc", "abc"],
    ["Integer", "9007199254740993", "9007199254740993"],
  ])("reads %s %j as %j", (dataType, text, expected) => {
    expect(scriptParamValue(dataType, text, name)).toBe(expected);
  });

  it.each([
    ["Float", "0.5", 0.5],
    ["Float", ".5", 0.5],
    ["Float", "5.", 5],
    ["Float", "-2.5E-1", -0.25],
    ["double", "1e3", 1000],
    ["Number", " 7 ", 7],
    ["Float", "1,5", "1,5"],
    ["Float", "", ""],
    ["Float", "   ", "   "],
    ["Float", "abc", "abc"],
    ["Float", "Infinity", "Infinity"],
    ["Float", "NaN", "NaN"],
    ["Float", "0x10", "0x10"],
  ])("reads %s %j as %j", (dataType, text, expected) => {
    expect(scriptParamValue(dataType, text, name)).toBe(expected);
  });

  it.each([
    ["TRUE", true], ["true", true], ["1", true], [" true ", true],
    ["False", false], ["0", false],
    ["yes", "yes"], ["", ""], ["2", "2"],
  ])("reads the Boolean %j as %j", (text, expected) => {
    expect(scriptParamValue("Boolean", text, name)).toBe(expected);
  });

  it("names a connection by what it is called, however the type is written, and keeps what it cannot find", () => {
    expect(scriptParamValue("mqtt broker", "srv-1", name)).toBe("PLC_Line1");
    expect(scriptParamValue(" OPC-UA SERVER ", " srv-1 ", name)).toBe("PLC_Line1");
    expect(scriptParamValue("OPC-UA Server", "  ", name)).toBe("");
    expect(scriptParamValue("OPC-UA Server", " gone ", name)).toBe(" gone ");
  });

  it("keeps text, including its spaces, for any other type", () => {
    expect(scriptParamValue("String", "  x  ", name)).toBe("  x  ");
    expect(scriptParamValue(null, "1", name)).toBe("1");
    expect(scriptParamValue("Datetime", "2026-01-01", name)).toBe("2026-01-01");
  });
});

describe("scriptParamValues", () => {
  it("lets the instance's values win over the built-ins, and those over the type's defaults", () => {
    const values = scriptParamValues({
      params: { ID: "from-instance" },
      builtins: { ID: "from-builtins", TagName: "Speed" },
      paramDefaults: { ID: "from-defaults", Limit: "10" },
    });

    expect(values).toEqual({ ID: "from-instance", TagName: "Speed", Limit: "10" });
  });

  it("leaves out a name a placeholder could not use, such as a nested type's own parameter", () => {
    const values = scriptParamValues({ params: { "Cond.ID": "x", "1abc": "y", "a-b": "z", _ok: "1", Fine2: "2" }, builtins: {}, paramDefaults: {} });

    expect(values).toEqual({ _ok: "1", Fine2: "2" });
  });
});


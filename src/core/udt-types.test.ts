import { describe, expect, it } from "vitest";
import type { UdtMember, UdtType } from "../types/index.js";
import { substituteParams } from "./index.js";
import { memberSubstituteCtx, paramDataTypes, scriptParamKind, scriptParamValue, scriptParamValues } from "./udt-types.js";

const fan = {
  rootMemberKey: "doc",
  parameters: [
    { name: "ID", dataType: "String", defaultValue: "{InstanceName}_DB" },
    { name: "OPCUA", dataType: "OPC-UA Server", defaultValue: "server-1" },
  ],
  members: [
    { memberPath: "Speed", kind: "expression" },
    { memberPath: "Cond", kind: "udt", typeRef: "[default]Conds", memberParams: { ID: "{ID}.Cond" } },
  ] as UdtMember[],
} as Pick<UdtType, "members" | "parameters" | "rootMemberKey">;

// Mirrors the gateway's ExpressionParamsValuesTests: params and the {placeholders} come from one context.
describe("memberSubstituteCtx and scriptParamValues", () => {
  it("gives a member the built-ins and the type's parameters, the instance's values over the defaults", () => {
    const ctx = memberSubstituteCtx(fan, { OPCUA: "plc-2" }, "Plant.Fans.M01", "Speed");
    const values = scriptParamValues(ctx);
    expect(values).toMatchObject({
      InstanceName: "M01", InstancePath: "Plant.Fans.M01", InstanceParent: "Plant.Fans",
      TagName: "Speed", TagPath: "Speed", RootMember: "doc",
      ID: "M01_DB", OPCUA: "plc-2",
    });
    for (const [name, value] of Object.entries(values)) expect(substituteParams(`{${name}}`, ctx)).toBe(value);
  });

  it("gives a member of a nested type what the nesting member hands down", () => {
    const ctx = memberSubstituteCtx(fan, { "Cond.OPCUA": "plc-9" }, "Plant.M01", "Cond.Interlock");
    const values = scriptParamValues(ctx);
    expect(values).toMatchObject({ ID: "M01_DB.Cond", OPCUA: "plc-9", TagName: "Interlock", TagPath: "Cond.Interlock" });
    for (const [name, value] of Object.entries(values)) expect(substituteParams(`{${name}}`, ctx)).toBe(value);
  });

  it("lets a parameter named like a built-in win, as a placeholder does", () => {
    const ctx = memberSubstituteCtx(fan, { TagName: "mine" }, "Plant.M01", "Speed");
    expect(scriptParamValues(ctx).TagName).toBe("mine");
    expect(substituteParams("{TagName}", ctx)).toBe("mine");
  });
});

describe("typed params", () => {
  const names: Record<string, string> = { "srv-1": "PLC_Line1" };
  const name = (id: string) => names[id];

  it("gives a numeric parameter as a number and a boolean as a boolean", () => {
    expect(scriptParamValue("Integer", "42", name)).toBe(42);
    expect(scriptParamValue("Float", "0.5", name)).toBe(0.5);
    expect(scriptParamValue("Boolean", "true", name)).toBe(true);
    expect(scriptParamValue("Boolean", "0", name)).toBe(false);
  });

  it("gives a connection parameter as the connection's name", () => {
    expect(scriptParamValue("OPC-UA Server", "srv-1", name)).toBe("PLC_Line1");
    expect(scriptParamValue("Server", "srv-1", name)).toBe("PLC_Line1");
    expect(scriptParamValue("MQTT Broker", "", name)).toBe("");
  });

  it("keeps as text what the type can't read, and text as text", () => {
    expect(scriptParamValue("Integer", "3.5", name)).toBe("3.5");
    expect(scriptParamValue("Boolean", "maybe", name)).toBe("maybe");
    expect(scriptParamValue("OPC-UA Server", "gone", name)).toBe("gone");
    expect(scriptParamValue("String", "007", name)).toBe("007");
    expect(scriptParamValue(undefined, "M01", name)).toBe("M01");
  });

  it("names the kind a data type gives", () => {
    expect(["Integer", "Float", "Boolean", "String", "OPC-UA Server"].map(scriptParamKind)).toEqual(["number", "number", "boolean", "string", "string"]);
  });

  it("reads a nested type's parameter types inside it", () => {
    const conds = { path: "[default]Conds", parameters: [{ name: "Limit", dataType: "Float", defaultValue: "" }] } as Pick<UdtType, "path" | "parameters">;
    expect(paramDataTypes(fan, "Speed", [conds])).toEqual({ ID: "String", OPCUA: "OPC-UA Server" });
    expect(paramDataTypes(fan, "Cond.Interlock", [conds])).toEqual({ ID: "String", OPCUA: "OPC-UA Server", Limit: "Float" });
  });
});

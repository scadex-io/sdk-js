import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./rest.js";
import { descendantTypePaths, effectiveMembers, effectiveParameters, typeIsOrExtends } from "../core/udt-types.js";
import type { UdtMember, UdtType } from "../types/index.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

const OPCUA = "io.scadex.driver.opcua";
const MQTT = "io.scadex.driver.mqtt";

describe("type inheritance in the client", () => {
  let calls: Call[];
  let reply: (call: Call) => Response;
  const client = new Client("http://gateway/");
  const sent = () => JSON.parse(String(calls[calls.length - 1].init.body)) as { parentTypePath?: string; members: Record<string, unknown>[] };

  beforeEach(() => {
    calls = [];
    reply = () => json({ id: "t", path: "[default]Child", name: "Child", parameters: [], members: [] });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return reply({ url, init });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("sends only the keys a patch names, so moving a node leaves the parent's server alone", async () => {
    await client.udt.types.update("t", {
      parentTypePath: "[default]Motor",
      members: [{ memberPath: "Run", kind: "opcua", overrides: { nodeId: "ns=4;s=Drive.Run" } }],
    });

    const { members, parentTypePath } = sent();
    expect(parentTypePath).toBe("[default]Motor");
    expect(members[0].overrides).toEqual({ binding: { nodeId: "ns=4;s=Drive.Run" } });
    // The row's own binding columns stay out of a patch row.
    expect(members[0]).not.toHaveProperty("producerModuleId");
    expect(members[0]).not.toHaveProperty("producerInstanceRef");
  });

  it("translates a server and a topic into the gateway's names, one key each", async () => {
    await client.udt.types.update("t", {
      members: [{ memberPath: "Temp", kind: "mqtt", overrides: { mqttServerRef: "{Broker2}", topic: "plant/{Id}/t" } }],
    });

    expect(sent().members[0].overrides).toEqual({ producerInstanceRef: "{Broker2}", binding: { topic: "plant/{Id}/t" } });
  });

  it("names the driver when a patch changes the kind", async () => {
    await client.udt.types.update("t", { members: [{ memberPath: "Run", kind: "opcua", overrides: { kind: "mqtt", topic: "t" } }] });
    expect(sent().members[0].overrides).toEqual({ kind: "mqtt", producerModuleId: MQTT, binding: { topic: "t" } });

    await client.udt.types.update("t", { members: [{ memberPath: "Run", kind: "opcua", overrides: { kind: "memory" } }] });
    expect(sent().members[0].overrides).toEqual({ kind: "memory", producerModuleId: null });
  });

  it("leaves the driver alone on a patch of a member some other driver reads, whose kind is external", async () => {
    const s7 = "io.scadex.driver.s7";
    // As an export writes it, with the driver named, and as a form sends it, with only the kind beside what changed.
    await client.udt.types.update("t", {
      members: [{ memberPath: "Run", kind: "external", overrides: { kind: "external", producerModuleId: s7, binding: { offset: "4" } } }],
    });
    expect(sent().members[0].overrides).toEqual({ kind: "external", producerModuleId: s7, binding: { offset: "4" } });

    await client.udt.types.update("t", { members: [{ memberPath: "Run", kind: "external", overrides: { kind: "external", engUnit: "rpm" } }] });
    expect(sent().members[0].overrides).toEqual({ kind: "external", engUnit: "rpm" });
  });

  it("passes other override keys through untouched", async () => {
    await client.udt.types.update("t", {
      members: [{ memberPath: "Run", kind: "opcua", overrides: { enabled: false, engUnit: "rpm", alarms: [] } }],
    });

    expect(sent().members[0].overrides).toEqual({ enabled: false, engUnit: "rpm", alarms: [] });
  });

  it("still restates the whole binding for an ordinary member", async () => {
    await client.udt.types.update("t", { members: [{ memberPath: "Run", kind: "opcua", nodeId: "ns=3;s=Run", serverRef: "{OPCUA}" }] });

    expect(sent().members[0]).toMatchObject({ producerModuleId: OPCUA, producerInstanceRef: "{OPCUA}", binding: { nodeId: "ns=3;s=Run" } });
  });

  it("reads a patch back in a member's own names, using the driver the member ends up with", async () => {
    const motorRun: UdtMember = { memberPath: "Run", kind: "opcua", producerModuleId: OPCUA, producerInstanceRef: "{OPCUA}", binding: { nodeId: "ns=4;s=Drive.Run" } };
    reply = () => json({
      id: "t", path: "[default]Child", name: "Child", parentTypeId: "m", parentTypePath: "[default]Motor", parameters: [],
      members: [{ memberPath: "Run", kind: "opcua", overrides: { binding: { nodeId: "ns=4;s=Drive.Run" }, producerInstanceRef: "{Other}" } }],
      effectiveMembers: [motorRun],
    });

    const type = await client.udt.types.get("t");

    expect(type.members[0].overrides).toEqual({ nodeId: "ns=4;s=Drive.Run", serverRef: "{Other}" });
    // The merged view is read like any type's members.
    expect(type.effectiveMembers?.[0]).toMatchObject({ nodeId: "ns=4;s=Drive.Run", serverRef: "{OPCUA}" });
  });

  it("carries the parent through an export import", async () => {
    await client.udt.types.importTypes("[default]Copies", {
      version: 1, type: "udt-type-export", exportedPath: "[default]Child",
      types: [{ relativePath: "Child", name: "Child", parentTypePath: "[default]Motor", parameters: [], members: [{ memberPath: "Run", kind: "opcua", overrides: { nodeId: "n" } }] }],
    });

    const body = JSON.parse(String(calls[0].init.body)) as { data: { types: { parentTypePath: string; members: { overrides: unknown }[] }[] } };
    expect(body.data.types[0].parentTypePath).toBe("[default]Motor");
    expect(body.data.types[0].members[0].overrides).toEqual({ binding: { nodeId: "n" } });
  });
});

describe("reading a type that extends another", () => {
  const own: UdtMember = { memberPath: "Speed", kind: "memory" };
  const merged: UdtMember = { memberPath: "Run", kind: "memory" };
  const standalone = { members: [own], parameters: [{ name: "A", dataType: "String", defaultValue: "" }] } as Pick<UdtType, "members" | "parameters">;

  it("uses a type's own rows when it extends nothing", () => {
    expect(effectiveMembers(standalone)).toEqual([own]);
    expect(effectiveParameters(standalone)).toEqual(standalone.parameters);
  });

  it("prefers the merged view when there is one", () => {
    const type = { ...standalone, effectiveMembers: [merged, own], effectiveParameters: [] };
    expect(effectiveMembers(type)).toEqual([merged, own]);
    expect(effectiveParameters(type)).toEqual([]);
  });

  const types = [
    { id: "1", path: "[default]Motor", parentTypeId: null },
    { id: "2", path: "[default]MotorWithSpeed", parentTypeId: "1" },
    { id: "3", path: "[default]Fast", parentTypeId: "2" },
    { id: "4", path: "[default]Valve", parentTypeId: null },
  ];

  it("knows a type is its ancestor or extends it, however far up", () => {
    expect(typeIsOrExtends(types[2], "[default]Fast", types)).toBe(true);
    expect(typeIsOrExtends(types[2], "[default]Motor", types)).toBe(true);
    expect(typeIsOrExtends(types[0], "[default]Fast", types)).toBe(false);
    expect(typeIsOrExtends(types[3], "[default]Motor", types)).toBe(false);
  });

  it("lists the types that extend one, which it can't itself extend", () => {
    expect([...descendantTypePaths("[default]Motor", types)].sort()).toEqual(["[default]Fast", "[default]MotorWithSpeed"]);
    expect(descendantTypePaths("[default]Fast", types).size).toBe(0);
  });

  it("does not loop on a broken cycle", () => {
    const loop = [{ id: "a", path: "A", parentTypeId: "b" }, { id: "b", path: "B", parentTypeId: "a" }];
    expect(typeIsOrExtends(loop[0], "C", loop)).toBe(false);
  });
});

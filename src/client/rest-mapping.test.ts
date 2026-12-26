import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, MODULE_IDS, ScadexApiError } from "./rest.js";
import type { UdtMember } from "../types/index.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** A gateway the test scripts: `reply` sees each request and answers it. */
function gateway() {
  const calls: Call[] = [];
  const state = { reply: (_call: Call): Response => json({}) };
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
    const call = { url, init };
    calls.push(call);
    return state.reply(call);
  }));
  return {
    calls,
    answer: (reply: (call: Call) => Response) => { state.reply = reply; },
    bodyOf: (call: Call | undefined) => JSON.parse(String(call?.init.body)) as Record<string, unknown>,
  };
}

const OPC = MODULE_IDS.opcua;
const MQTT = MODULE_IDS.mqtt;

afterEach(() => { vi.unstubAllGlobals(); });

describe("tag bindings, in the gateway's names and back", () => {
  let gw: ReturnType<typeof gateway>;
  const client = new Client("http://gateway");
  beforeEach(() => { gw = gateway(); });

  it("sends an OPC UA tag's server and node as a neutral binding to the OPC UA module, beside what was given", async () => {
    await client.tags.create({ path: "[P]Tank", name: "Tank", kind: "opcua", serverId: "s1", nodeId: "ns=2;s=Tank" });

    expect(gw.bodyOf(gw.calls[0])).toMatchObject({
      path: "[P]Tank",
      kind: "opcua",
      producerModuleId: OPC,
      producerInstanceId: "s1",
      producerInstanceRef: "s1",
      binding: { nodeId: "ns=2;s=Tank" },
    });
  });

  it("sends an MQTT tag's broker, topic and payload format as a neutral binding to the MQTT module", async () => {
    await client.tags.create({ path: "[P]T", name: "T", kind: "mqtt", mqttServerId: "m1", topic: "plant/t", payloadFormat: "json" });

    expect(gw.bodyOf(gw.calls[0])).toMatchObject({
      producerModuleId: MQTT,
      producerInstanceId: "m1",
      producerInstanceRef: "m1",
      binding: { topic: "plant/t", payloadFormat: "json" },
    });
  });

  it("says null, not nothing, for the parts of a binding that were not given", async () => {
    await client.tags.create({ path: "[P]A", name: "A", kind: "opcua" });
    await client.tags.create({ path: "[P]B", name: "B", kind: "mqtt" });

    expect(gw.bodyOf(gw.calls[0])).toMatchObject({ producerModuleId: OPC, producerInstanceId: null, binding: { nodeId: null } });
    expect(gw.bodyOf(gw.calls[1])).toMatchObject({ producerModuleId: MQTT, producerInstanceId: null, binding: { topic: null, payloadFormat: null } });
  });

  it("adds no binding to a tag that has none, or to a change that does not touch one", async () => {
    await client.tags.create({ path: "[P]M", name: "M", kind: "memory" });
    await client.tags.update("t1", { enabled: false });

    for (const call of gw.calls) {
      const body = gw.bodyOf(call);
      expect(body).not.toHaveProperty("binding");
      expect(body).not.toHaveProperty("producerModuleId");
    }
  });

  it("translates the overrides of a tag too, keeping the ones that are not bindings", async () => {
    await client.tags.update("t1", { overrides: { nodeId: "ns=2;s=X", engUnit: "bar" } });

    expect(gw.bodyOf(gw.calls[0]).overrides).toMatchObject({ engUnit: "bar", producerModuleId: OPC, binding: { nodeId: "ns=2;s=X" } });
  });

  describe("entries already in the gateway's names", () => {
    // As the gateway's export writes them: the kind, and null for whatever a row has nothing of.
    const tagEntry = {
      relativePath: "Tank", kind: "opcua", enabled: true,
      producerModuleId: OPC, producerInstanceId: "s1", binding: { nodeId: "ns=2;s=Tank" },
    };
    const members = [
      { memberPath: "Level", kind: "opcua", producerModuleId: OPC, producerInstanceRef: "{Server}", binding: { nodeId: "{Root}.Level" } },
      { memberPath: "State", kind: "mqtt", producerModuleId: MQTT, producerInstanceRef: "m1", binding: { topic: "plant/state", payloadFormat: "json" } },
      { memberPath: "Spare", kind: "opcua", producerModuleId: null, producerInstanceRef: "{Server}", binding: null },
    ];

    it("keeps the driver, connection and binding of an imported tag", async () => {
      await client.tags.importTags("[P]", { version: 1, type: "tag-export", exportedPath: "[P]", tags: [tagEntry] });

      expect(gw.bodyOf(gw.calls[0]).data).toMatchObject({ tags: [tagEntry] });
    });

    it("keeps the bindings of the members of an imported type", async () => {
      await client.udt.types.importTypes("[P]", {
        version: 1, type: "udt-type-export", exportedPath: "[P]",
        types: [{ relativePath: "Tank", name: "Tank", members: members as unknown as UdtMember[] }],
      });

      expect(gw.bodyOf(gw.calls[0]).data).toEqual(expect.objectContaining({ types: [{ relativePath: "Tank", name: "Tank", members }] }));
    });

    it("keeps them when a tag or a type is made or changed with them", async () => {
      gw.answer(() => json({ members: [] }));
      await client.tags.create({ path: "[P]Tank", name: "Tank", kind: "opcua", producerModuleId: OPC, producerInstanceId: "s1", binding: { nodeId: "n" } } as never);
      await client.udt.types.update("u1", { members: members as unknown as UdtMember[] });

      expect(gw.bodyOf(gw.calls[0])).toMatchObject({ producerModuleId: OPC, producerInstanceId: "s1", binding: { nodeId: "n" } });
      expect(gw.bodyOf(gw.calls[1]).members).toEqual(members);
    });

    it("still takes a node id or topic over the binding it was read with, which is how an edit is sent", async () => {
      gw.answer(() => json({ members: [] }));
      await client.udt.types.update("u1", {
        members: [
          { memberPath: "Level", kind: "external", producerModuleId: OPC, producerInstanceRef: "s1", binding: { nodeId: "old" }, serverRef: "s1", nodeId: "new" },
          { memberPath: "State", kind: "mqtt", producerModuleId: MQTT, binding: { topic: "old" }, topic: "new" },
        ] as unknown as UdtMember[],
      });

      expect(gw.bodyOf(gw.calls[0]).members).toMatchObject([
        { producerInstanceRef: "s1", binding: { nodeId: "new" } },
        { binding: { topic: "new" } },
      ]);
    });
  });

  describe("what the gateway sends back", () => {
    const bound = (moduleId: string, configuration: Record<string, unknown>, kind = "external") =>
      ({ id: "t1", path: "[P]A", name: "A", kind, binding: { moduleId, instanceId: "i1", configuration } });

    it("shows a discovered OPC UA tag as an opcua tag, with its server and node", async () => {
      gw.answer(() => json(bound(OPC, { nodeId: "ns=2;s=A" })));

      expect(await client.tags.get("t1")).toMatchObject({ kind: "opcua", opcua: { serverId: "i1", nodeId: "ns=2;s=A" } });
    });

    it("shows a discovered MQTT tag as an mqtt tag, with its broker, topic and payload format", async () => {
      gw.answer(() => json(bound(MQTT, { topic: "a/b", payloadFormat: "raw" })));

      expect(await client.tags.get("t1")).toMatchObject({ kind: "mqtt", mqtt: { mqttServerId: "i1", topic: "a/b", payloadFormat: "raw" } });
    });

    it("keeps a kind the gateway already named, and reads a binding part that is not text as missing", async () => {
      gw.answer(() => json(bound(OPC, { nodeId: 42 }, "derived")));

      expect(await client.tags.get("t1")).toMatchObject({ kind: "derived", opcua: { serverId: "i1", nodeId: null } });
    });

    it("leaves a tag alone when it has no binding, or one from a module that is not a protocol driver", async () => {
      const plain = { id: "t2", path: "[P]M", name: "M", kind: "memory" };
      const other = bound("io.example.other", { x: 1 });
      gw.answer(() => json(plain));
      expect(await client.tags.get("t2")).toEqual(plain);
      gw.answer(() => json(other));
      expect(await client.tags.get("t1")).toEqual(other);
    });

    it("does the same for every tag of a list, a folder's children and a copy", async () => {
      gw.answer(() => json([bound(OPC, { nodeId: "n1" }), { id: "t2", kind: "memory" }]));
      const all = await client.tags.list();
      const children = await client.tags.listChildren("[P]");
      expect(all.map(tag => tag.kind)).toEqual(["opcua", "memory"]);
      expect(children.map(tag => tag.kind)).toEqual(["opcua", "memory"]);

      gw.answer(() => json(bound(MQTT, { topic: "t" })));
      expect((await client.tags.copy("t1", { newName: "B" })).kind).toBe("mqtt");
    });

    it("resolves a node id from the binding when the gateway sends none of its own", async () => {
      gw.answer(() => json({ sourceTag: null, property: null, producerModuleId: OPC, binding: { nodeId: "ns=2;s=A" } }));
      expect((await client.tags.resolve("t1")).nodeId).toBe("ns=2;s=A");

      gw.answer(() => json({ nodeId: "ns=9;s=Z", sourceTag: null, property: null, producerModuleId: OPC, binding: { nodeId: "ns=2;s=A" } }));
      expect((await client.tags.resolve("t1")).nodeId).toBe("ns=9;s=Z");

      gw.answer(() => json({ sourceTag: "[P]B", property: "value", producerModuleId: MQTT, binding: { nodeId: "ns=2;s=A" } }));
      expect((await client.tags.resolve("t1")).nodeId).toBeNull();
    });
  });
});

describe("tag providers", () => {
  const client = new Client("http://gateway");

  it("answers a rename with the provider and what was rewritten, and any other change with just the provider", async () => {
    const gw = gateway();
    const provider = { id: "p1", name: "Plant" };
    const renamed = { tags: 4, types: 1 };

    gw.answer(() => json({ provider, renamed }));
    expect(await client.tagProviders.update("Old", { name: "Plant" } as never)).toEqual({ provider, renamed });

    gw.answer(() => json(provider));
    expect(await client.tagProviders.update("Plant", { enabled: false } as never)).toEqual({ provider, renamed: null });
  });
});

describe("views on a screen", () => {
  it("are given as a list, without the envelope", async () => {
    const gw = gateway(), views = [{ viewId: "v1", screens: 2, people: ["Ada"] }];
    gw.answer(() => json({ views }));
    expect(await new Client("http://gateway").views.open()).toEqual(views);
    expect(gw.calls[0]!.url).toBe("http://gateway/api/v1/views/open");
  });
});

describe("modules that may not be installed", () => {
  const client = new Client("http://gateway");
  let gw: ReturnType<typeof gateway>;
  beforeEach(() => { gw = gateway(); });

  const statuses: [string, (c: Client) => Promise<unknown>][] = [
    ["historian", c => c.historian.status()],
    ["scripts", c => c.cron.status()],
    ["mqtt broker", c => c.mqttBroker.status()],
    ["modbus server", c => c.modbusServer.status()],
  ];

  describe.each(statuses)("the %s status", (_name, status) => {
    it.each([404, 503])("is null when the gateway answers %s: the module is not there or not running", async code => {
      gw.answer(() => json({ message: "no module" }, code));

      expect(await status(client)).toBeNull();
    });

    it("is what the gateway says when the module is running", async () => {
      gw.answer(() => json({ state: "running" }));

      expect(await status(client)).toEqual({ state: "running" });
    });

    it.each([500, 403, 401])("still fails when the gateway answers %s", async code => {
      gw.answer(() => json({ message: "no" }, code));

      await expect(status(client)).rejects.toMatchObject({ status: code });
    });

    it("still fails when the gateway cannot be reached at all", async () => {
      gw.answer(() => { throw new TypeError("fetch failed"); });

      await expect(status(client)).rejects.toThrow("fetch failed");
    });
  });

  it("lists no OPC UA servers or MQTT brokers when their drivers are not installed, but fails on any other error", async () => {
    gw.answer(() => json({ message: "none" }, 404));
    expect(await client.opc.list()).toEqual([]);
    expect(await client.mqtt.list()).toEqual([]);

    gw.answer(() => json({ message: "broken" }, 500));
    await expect(client.opc.list()).rejects.toBeInstanceOf(ScadexApiError);
    await expect(client.mqtt.list()).rejects.toBeInstanceOf(ScadexApiError);
  });
});

describe("drivers", () => {
  const client = new Client("http://gateway");
  let gw: ReturnType<typeof gateway>;
  beforeEach(() => { gw = gateway(); });

  it("lists the modules that are drivers and running, not stopped drivers or other kinds of module", async () => {
    gw.answer(() => json([
      { id: "a", kind: "driver", state: "running", driver: { technology: "x" } },
      { id: "b", kind: "driver", state: "stopped", driver: { technology: "x" } },
      { id: "c", kind: "driver", state: "running", driver: null },
      { id: "d", kind: "historian", state: "running", driver: { technology: "x" } },
    ]));

    expect((await client.drivers.list()).map(module => module.id)).toEqual(["a"]);
  });

  it("makes one tag for each proposal, named after the last part of its path and bound as the driver proposed", async () => {
    gw.answer(() => json({ id: "t", path: "x", name: "x", kind: "external" }));

    await client.drivers.createTags("io.example.driver", "c1", [
      { sourceId: "1", suggestedPath: "[P]Plant.Tank.Level", kind: "", binding: { address: 40001 }, dataType: 7 },
      { sourceId: "2", suggestedPath: "Flow", kind: "custom", binding: { topic: "f" }, dataType: null },
    ]);

    expect(gw.calls.map(call => call.url)).toEqual(["http://gateway/api/v1/tags", "http://gateway/api/v1/tags"]);
    expect(gw.bodyOf(gw.calls[0])).toMatchObject({
      path: "[P]Plant.Tank.Level", name: "Level", kind: "external", enabled: true,
      producerModuleId: "io.example.driver", producerInstanceId: "c1", binding: { address: 40001 }, dataType: 7,
    });
    expect(gw.bodyOf(gw.calls[1])).toMatchObject({ path: "Flow", name: "Flow", kind: "custom", binding: { topic: "f" } });
    expect(gw.bodyOf(gw.calls[1])).not.toHaveProperty("dataType");
  });

  it("makes no tags for no proposals", async () => {
    await client.drivers.createTags("io.example.driver", "c1", []);

    expect(gw.calls).toEqual([]);
  });

  it("tells for each proposal whether its tag was made, with the gateway's reason when not, and makes the rest anyway", async () => {
    gw.answer(call => gw.bodyOf(call).path === "Plant.Flow"
      ? json({ statusCode: 409, message: "A tag already exists at that path. Choose another name." }, 409)
      : json({ id: "t", path: gw.bodyOf(call).path, name: "x", kind: "external" }));
    const proposals = [
      { sourceId: "1", suggestedPath: "Plant.Level", kind: "", binding: { nodeId: "a" } },
      { sourceId: "2", suggestedPath: "Plant.Flow", kind: "", binding: { nodeId: "b" } },
    ];

    const results = await client.drivers.createTagsSettled("io.example.driver", "c1", proposals);

    expect(gw.calls).toHaveLength(2);
    expect(results.map(result => [result.proposal.sourceId, result.ok])).toEqual([["1", true], ["2", false]]);
    const failed = results[1]!;
    expect(!failed.ok && failed.error instanceof Error ? failed.error.message : "").toContain("A tag already exists at that path");
    // createTags itself keeps its old answer: it rejects when any tag wasn't made.
    await expect(client.drivers.createTags("io.example.driver", "c1", proposals)).rejects.toThrow("already exists");
  });
});

describe("OPC UA servers and MQTT brokers as the dashboard shows them", () => {
  const client = new Client("http://gateway");
  let gw: ReturnType<typeof gateway>;
  beforeEach(() => { gw = gateway(); });

  it("shows a driver connection as a server with the address it was configured with, or none", async () => {
    gw.answer(() => json([
      { id: "s1", name: "PLC", enabled: true, configuration: { url: "opc.tcp://plc:4840" } },
      { id: "s2", name: "New", enabled: false, configuration: { url: 42 } },
    ]));

    expect(await client.opc.list()).toEqual([
      { id: "s1", name: "PLC", enabled: true, url: "opc.tcp://plc:4840" },
      { id: "s2", name: "New", enabled: false, url: "" },
    ]);
  });

  it("reads one OPC UA server by its id", async () => {
    gw.answer(() => json({ id: "s1", name: "PLC", enabled: false, configuration: { url: "opc.tcp://plc:4840", security: "None" } }));

    expect(await client.opc.get("s1")).toEqual({ id: "s1", name: "PLC", enabled: false, url: "opc.tcp://plc:4840" });
    expect(gw.calls[0]!.url).toBe("http://gateway/api/v1/modules/io.scadex.driver.opcua/connections/s1");

    gw.answer(() => json({ id: "s2", name: "New", enabled: true, configuration: {} }));
    expect((await client.opc.get("s2")).url).toBe("");
  });

  it("shows a broker with its settings, and the defaults for the ones that were never set", async () => {
    gw.answer(() => json({
      id: "m1", name: "Broker", enabled: true,
      configuration: { url: "mqtts://b", username: "u", clientId: "c", qos: "2", protocolVersion: "3.1.1", trustAnyCertificate: true, managedBy: "io.scadex.broker.mqtt" },
    }));
    expect(await client.mqtt.get("m1")).toEqual({
      id: "m1", name: "Broker", enabled: true, url: "mqtts://b", username: "u", clientId: "c", qos: 2,
      protocolVersion: "3.1.1", trustAnyCertificate: true, managedBy: "io.scadex.broker.mqtt",
    });

    gw.answer(() => json({ id: "m2", name: "Bare", enabled: true, configuration: { username: 5, trustAnyCertificate: "true", protocolVersion: "4" } }));
    expect(await client.mqtt.get("m2")).toEqual({
      id: "m2", name: "Bare", enabled: true, url: "", username: null, clientId: null, qos: 0,
      protocolVersion: "5.0", trustAnyCertificate: false, managedBy: null,
    });
  });

  it("lists the tags that read from a server with their parent folder and node, or topic", async () => {
    gw.answer(() => json([
      { tagId: "1", path: "Plant.Tank.Level", name: "Level", enabled: true, binding: { nodeId: "ns=2;s=L", topic: "t/l", payloadFormat: "json" } },
      { tagId: "2", path: "Top", name: "Top", enabled: false, binding: { nodeId: 5 } },
    ]));

    const opc = await client.opc.tags("s1");
    expect(opc).toEqual([
      { tagId: "1", tagPath: "Plant.Tank.Level", tagName: "Level", parentPath: "Plant.Tank", enabled: true, nodeId: "ns=2;s=L", isUdtMember: false, udtInstancePath: null },
      { tagId: "2", tagPath: "Top", tagName: "Top", parentPath: null, enabled: false, nodeId: null, isUdtMember: false, udtInstancePath: null },
    ]);
    const mqtt = await client.mqtt.tags("m1");
    expect(mqtt[0]).toMatchObject({ topic: "t/l", payloadFormat: "json", parentPath: "Plant.Tank" });
    expect(mqtt[1]).toMatchObject({ topic: null, payloadFormat: null });
  });

  it("browses an OPC UA server in the terms of its nodes", async () => {
    gw.answer(() => json({
      status: "ok",
      items: [
        { id: "ns=2;s=Folder", label: "Folder", kind: "container", hasChildren: true, binding: {}, metadata: { nodeClass: "1" } },
        { id: "ns=2;s=Var", label: "Var", kind: "signal", hasChildren: false, binding: {} },
        { id: "ns=2;s=Obj", label: "Obj", kind: "container", hasChildren: true, binding: {} },
      ],
    }));

    const result = await client.opc.browse("s1", "ns=2;s=Root");

    expect(gw.bodyOf(gw.calls[0])).toEqual({ parentId: "ns=2;s=Root", options: null });
    expect(result).toEqual({
      statusCode: "Good",
      nodes: [
        { name: "Folder", nodeId: "ns=2;s=Folder", nodeClass: 1 },
        { name: "Var", nodeId: "ns=2;s=Var", nodeClass: 2 },
        { name: "Obj", nodeId: "ns=2;s=Obj", nodeClass: 1 },
      ],
    });
  });

  it("says why a browse was not Good, with the driver's message when it gave one", async () => {
    gw.answer(() => json({ status: "unreachable", message: "Connection refused", items: [] }));
    expect((await client.opc.browse("s1")).statusCode).toBe("Connection refused");

    gw.answer(() => json({ status: "timeout", items: [] }));
    expect((await client.opc.browse("s1")).statusCode).toBe("timeout");
  });

  it("reads what a broker has seen as topics, with where each came from", async () => {
    gw.answer(() => json({
      status: "ok",
      items: [
        { id: "a/b", label: "b", kind: "signal", hasChildren: false, binding: { topic: "a/b" }, metadata: { value: "12", retained: "true", source: "configured" } },
        { id: "c", label: "c", kind: "signal", hasChildren: false, binding: {}, metadata: { retained: "false", source: "mystery" } },
        { id: "d", label: "d", kind: "signal", hasChildren: false, binding: { topic: "d" }, metadata: { source: "autoScan" } },
        { id: "e", label: "e", kind: "signal", hasChildren: false, binding: {} },
      ],
    }));

    expect(await client.mqtt.browseTopic("m1")).toEqual([
      { topic: "a/b", value: "12", retained: true, source: "configured" },
      { topic: "c", value: "", retained: false, source: "scan" },
      { topic: "d", value: "", retained: false, source: "autoScan" },
      { topic: "e", value: "", retained: false, source: "scan" },
    ]);
  });

  describe("the gateway's status", () => {
    const route = (answers: Record<string, Response | (() => Response)>) => (call: Call) => {
      const entry = Object.entries(answers).find(([suffix]) => new URL(call.url).pathname.endsWith(suffix));
      const found = entry?.[1];
      return typeof found === "function" ? found() : found ?? json({ message: "not found" }, 404);
    };

    it("puts each server's and broker's live state beside it, and zeros for one the driver does not know", async () => {
      gw.answer(route({
        [`${OPC}/connections`]: json([{ id: "s1", name: "PLC", enabled: true, configuration: { url: "u" } }, { id: "s2", name: "Gone", enabled: true, configuration: {} }]),
        [`${MQTT}/connections`]: json([{ id: "m1", name: "B", enabled: true, configuration: { url: "b" } }]),
        [`${OPC}/status`]: json({ connections: [{ id: "s1", connected: true, tagCount: 12 }] }),
        [`${MQTT}/status`]: json({ connections: [{ id: "m1", connected: true, tagCount: 3, topicCount: 8 }] }),
      }));

      const status = await client.status.get();

      expect(status.opc).toEqual([
        { id: "s1", name: "PLC", enabled: true, url: "u", connected: true, tagCount: 12 },
        { id: "s2", name: "Gone", enabled: true, url: "", connected: false, tagCount: 0 },
      ]);
      expect(status.mqtt).toEqual([
        { id: "m1", name: "B", enabled: true, url: "b", username: null, clientId: null, qos: 0, protocolVersion: "5.0", trustAnyCertificate: false, managedBy: null, connected: true, topicCount: 8, tagCount: 3 },
      ]);
    });

    it("is empty, not an error, on a gateway with neither driver", async () => {
      gw.answer(route({}));

      expect(await client.status.get()).toEqual({ opc: [], mqtt: [] });
    });
  });
});

describe("converting an OPC UA node to a type", () => {
  const client = new Client("http://gateway");
  let gw: ReturnType<typeof gateway>;
  const NODE = 'ns=3;s="Motors"."M001"';

  /** A gateway whose node reads as `value` (or fails), whose structure holds `variables` (or fails), and that saves the type. */
  const scan = (opts: { value?: unknown; readFails?: boolean; variables?: { relativePath: string; nodeId: string }[]; structureFails?: boolean }) =>
    gw.answer(call => {
      const url = new URL(call.url);
      if (url.pathname.endsWith("/read")) return opts.readFails ? json({ message: "BadNodeIdUnknown" }, 404) : json({ value: opts.value });
      if (url.pathname.endsWith("/structure")) return opts.structureFails ? json({ message: "Browse failed" }, 500) : json({ variables: opts.variables ?? [] });
      return json({ id: "type-1", path: "[P]Csw.Motor", name: "Motor", parameters: [], members: [] });
    });
  const created = () => gw.bodyOf(gw.calls.find(call => call.init.method === "POST")) as {
    path: string; name: string; rootMemberKey?: string; parameters: { name: string; defaultValue?: string }[]; members: Record<string, unknown>[];
  };

  beforeEach(() => { gw = gateway(); });

  it("makes a type from the fields of a structured variable when nothing is beneath it", async () => {
    scan({ value: { Name: "Pump", Speed: 42 } });

    const result = await client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]Csw.Motor" });

    expect(result).toEqual({ typeId: "type-1", typePath: "[P]Csw.Motor", fromStructure: true, skipped: [] });
    const type = created();
    expect(type).toMatchObject({ path: "[P]Csw.Motor", name: "Motor", rootMemberKey: "doc" });
    expect(type.parameters.map(parameter => [parameter.name, parameter.defaultValue])).toEqual([["OPCUA", "s1"], ["ID", "{InstanceName}"]]);
    expect(type.members.map(member => [member.memberPath, member.kind])).toEqual([["doc", "opcua"], ["Name", "derived"], ["Speed", "derived"]]);
  });

  it("makes a type from the variables beneath a node, each bound through the instance's own name", async () => {
    scan({
      value: 5,
      variables: [
        { relativePath: "Freq", nodeId: `${NODE}."Freq"` },
        { relativePath: "Elsewhere", nodeId: 'ns=9;s="Other"' },
      ],
    });

    const result = await client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]Csw.Motor" });

    expect(result).toEqual({ typeId: "type-1", typePath: "[P]Csw.Motor" });
    const type = created();
    expect(type).not.toHaveProperty("rootMemberKey");
    expect(type.members).toMatchObject([
      { memberPath: "Freq", kind: "opcua", nodeId: 'ns=3;s="Motors"."{ID}"."Freq"', serverRef: "{OPCUA}" },
      { memberPath: "Elsewhere", kind: "opcua", nodeId: 'ns=9;s="Other"' },
    ]);
  });

  it("reads the variables a structure holds from its one document and the rest from their own nodes", async () => {
    scan({
      value: { Freq: 50 },
      variables: [
        { relativePath: "Freq", nodeId: `${NODE}."Freq"` },
        { relativePath: "Mode", nodeId: `${NODE}."Mode"` },
      ],
    });

    await client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]Csw.Motor" });

    const type = created();
    expect(type.rootMemberKey).toBe("doc");
    expect(type.members.map(member => [member.memberPath, member.kind])).toEqual([["doc", "opcua"], ["Freq", "derived"], ["Mode", "opcua"]]);
    expect(type.members[1]).toMatchObject({ sourceTag: "./{RootMember}", property: "{TagPath}" });
  });

  it("gives the document a name no variable beneath the node uses", async () => {
    scan({
      value: { Freq: 50 },
      variables: [{ relativePath: "doc", nodeId: `${NODE}."doc"` }, { relativePath: "Freq", nodeId: `${NODE}."Freq"` }],
    });

    await client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]Csw.Motor" });

    expect(created().rootMemberKey).toBe("doc_");
    expect(created().members[0]).toMatchObject({ memberPath: "doc_", kind: "opcua" });
  });

  it("explains why nothing could be made when the node has no variables and is no structure", async () => {
    scan({ value: 5 });
    await expect(client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]T" })).rejects.toThrow("This node has no variables to convert");

    scan({ readFails: true });
    await expect(client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]T" })).rejects.toThrow("This node has no variables to convert");
    expect(gw.calls.every(call => call.init.method !== "POST")).toBe(true);
  });

  it("says that the variables could not be read when that is why there is nothing to make", async () => {
    scan({ value: 5, structureFails: true });

    await expect(client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]T" })).rejects.toThrow("Couldn't read the variables beneath this node: HTTP 500: Browse failed");
  });

  it("still makes the type from a structure's fields, and says what it could not read", async () => {
    scan({ value: { Speed: 1 }, structureFails: true });

    const result = await client.opc.convertToUdt("s1", { nodeId: NODE, typePath: "[P]T" });

    expect(result.fromStructure).toBe(true);
    expect(result.skipped).toEqual(["the node's own variables couldn't be read: HTTP 500: Browse failed"]);
  });
});

describe("types and instances as the dashboard reads them", () => {
  const client = new Client("http://gateway");
  let gw: ReturnType<typeof gateway>;
  beforeEach(() => { gw = gateway(); });

  const type = (members: unknown[], over: Record<string, unknown> = {}) =>
    ({ id: "t1", path: "[P]Motor", name: "Motor", parameters: [], members, ...over });

  it("reads each member's driver binding back as the names a member uses", async () => {
    gw.answer(() => json(type([
      { memberPath: "Speed", kind: "external", producerModuleId: OPC, producerInstanceRef: "{OPCUA}", binding: { nodeId: "ns=2;s=Speed" } },
      { memberPath: "Run", kind: "external", producerModuleId: MQTT, producerInstanceRef: "{Broker}", binding: { topic: "m/run", payloadFormat: "json" } },
      { memberPath: "Bare", kind: "external", producerModuleId: OPC, binding: { nodeId: 5 } },
      { memberPath: "Calc", kind: "expression" },
      { memberPath: "Other", kind: "external", producerModuleId: "io.example.driver", producerInstanceRef: "x", binding: { address: 1 } },
    ])));

    const { members } = await client.udt.types.get("t1");

    expect(members[0]).toMatchObject({ memberPath: "Speed", serverRef: "{OPCUA}", nodeId: "ns=2;s=Speed" });
    expect(members[1]).toMatchObject({ memberPath: "Run", mqttServerRef: "{Broker}", topic: "m/run", payloadFormat: "json" });
    expect(members[2]).toMatchObject({ memberPath: "Bare", serverRef: undefined, nodeId: undefined });
    expect(members[3]).toEqual({ memberPath: "Calc", kind: "expression" });
    expect(members[4]).not.toHaveProperty("serverRef");
    expect(members[4]).not.toHaveProperty("topic");
  });

  it("does the same for the members a type has once what it extends is merged in", async () => {
    gw.answer(() => json(type([], {
      effectiveMembers: [{ memberPath: "Speed", kind: "external", producerModuleId: OPC, producerInstanceRef: "{OPCUA}", binding: { nodeId: "ns=2;s=S" } }],
    })));

    const result = await client.udt.types.get("t1");

    expect(result.effectiveMembers?.[0]).toMatchObject({ serverRef: "{OPCUA}", nodeId: "ns=2;s=S" });
  });

  it("reads an instance's type and its tags the same way, and leaves a type that came as a summary alone", async () => {
    const speed = { memberPath: "Speed", kind: "external", producerModuleId: OPC, producerInstanceRef: "{OPCUA}", binding: { nodeId: "ns=2;s=S" } };
    gw.answer(() => json({
      id: "i1", tagPath: "[P]M1", type: type([speed]),
      memberTags: [{ id: "x", path: "[P]M1.Speed", name: "Speed", kind: "external", binding: { moduleId: OPC, instanceId: "s1", configuration: { nodeId: "ns=2;s=S" } } }],
    }));
    const one = await client.udt.instances.get("i1");
    expect(one.type?.members[0]).toMatchObject({ serverRef: "{OPCUA}" });
    expect(one.memberTags?.[0]).toMatchObject({ kind: "opcua", opcua: { serverId: "s1", nodeId: "ns=2;s=S" } });

    const summary = { id: "t1", path: "[P]Motor", name: "Motor" };
    gw.answer(() => json([{ id: "i2", tagPath: "[P]M2", type: summary }, { id: "i3", tagPath: "[P]M3" }]));
    const list = await client.udt.instances.list();
    expect(list[0]!.type).toEqual(summary);
    expect(list[1]).toMatchObject({ id: "i3" });
  });

  it("sends a member's server and node to the gateway as a neutral binding on the module that reads it", async () => {
    gw.answer(() => json(type([])));

    await client.udt.types.create({
      path: "[P]Motor", name: "Motor",
      members: [
        { memberPath: "Speed", kind: "opcua", serverRef: "{OPCUA}", nodeId: "ns=2;s=Speed" },
        { memberPath: "Run", kind: "mqtt", mqttServerRef: "{Broker}", topic: "m/run", payloadFormat: "json" },
        { memberPath: "Calc", kind: "expression" },
      ],
    });

    const sent = gw.bodyOf(gw.calls[0]).members as Record<string, unknown>[];
    expect(sent[0]).toMatchObject({ producerModuleId: OPC, producerInstanceRef: "{OPCUA}", binding: { nodeId: "ns=2;s=Speed" } });
    expect(sent[1]).toMatchObject({ producerModuleId: MQTT, producerInstanceRef: "{Broker}", binding: { topic: "m/run", payloadFormat: "json" } });
    expect(sent[2]).not.toHaveProperty("producerModuleId");
  });

  it("sends a change that leaves the members out without a members list", async () => {
    gw.answer(() => json(type([])));

    await client.udt.types.update("t1", { name: "Renamed" });

    expect(gw.bodyOf(gw.calls[0])).toEqual({ name: "Renamed" });
  });
});

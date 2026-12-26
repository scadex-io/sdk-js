import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./rest.js";
import { DEFAULT_TAG_HISTORY } from "../types/index.js";

/**
 * The routes the client calls on the gateway: for each method, which HTTP method, address and body it sends. The gateway
 * is a separate program, so these are the contract between the two and a typo in one is a broken page.
 *
 * Bodies and answers the tests do not care about are written `as never`.
 */
type Route = {
  name: string;
  call: (client: Client) => Promise<unknown>;
  method: string;
  /** The path and query, after the gateway's address. */
  url: string;
  /** What the call sends, parsed; leave out when it sends no body. */
  body?: unknown;
  /** What the gateway answers, for the calls that read the answer. Anything else is `{}`. */
  answer?: unknown;
};

const OPC = "/api/v1/modules/io.scadex.driver.opcua";
const MQTT = "/api/v1/modules/io.scadex.driver.mqtt";
const HISTORIAN = "/api/v1/modules/io.scadex.historian";
const CRON = "/api/v1/modules/io.scadex.cron";
const BROKER = "/api/v1/modules/io.scadex.broker.mqtt";
const MODBUS = "/api/v1/modules/io.scadex.server.modbus";
const VC = "/api/v1/modules/io.scadex.versioning";
const connection = { id: "c1", name: "PLC", enabled: true, configuration: {} };

const tagRoutes: Route[] = [
  { name: "tag providers: list", call: c => c.tagProviders.list(), method: "GET", url: "/api/v1/tag-providers" },
  { name: "tag providers: get, with the name escaped", call: c => c.tagProviders.get("Plant 1"), method: "GET", url: "/api/v1/tag-providers/Plant%201" },
  { name: "tag providers: create", call: c => c.tagProviders.create({ name: "Plant" }), method: "POST", url: "/api/v1/tag-providers", body: { name: "Plant" } },
  { name: "tag providers: set the default", call: c => c.tagProviders.setGatewayDefault("p1"), method: "PUT", url: "/api/v1/tag-providers/gateway-default", body: { id: "p1" } },
  { name: "tag providers: update", call: c => c.tagProviders.update("Plant", { name: "Plant2" } as never), method: "PATCH", url: "/api/v1/tag-providers/Plant", body: { name: "Plant2" } },
  { name: "tag providers: delete an empty one", call: c => c.tagProviders.delete("Plant"), method: "DELETE", url: "/api/v1/tag-providers/Plant" },
  { name: "tag providers: delete and move its tags", call: c => c.tagProviders.delete("Plant", { mode: "move" }), method: "DELETE", url: "/api/v1/tag-providers/Plant?mode=move" },
  {
    name: "tag providers: delete with its tags, naming it to confirm",
    call: c => c.tagProviders.delete("Plant", { mode: "delete", confirmName: "Plant" }),
    method: "DELETE",
    url: "/api/v1/tag-providers/Plant?mode=delete&confirmName=Plant",
  },
  { name: "tags: not good", call: c => c.tags.notGood(), method: "GET", url: "/api/v1/runtime/tags/not-good" },
  { name: "tags: bit maps", call: c => c.tags.bitMaps(), method: "GET", url: "/api/v1/tags/bit-maps" },
  { name: "tags: count", call: c => c.tags.count(), method: "GET", url: "/api/v1/tags/count", answer: { count: 0 } },
  { name: "tags: index", call: c => c.tags.index(), method: "GET", url: "/api/v1/tags/index", answer: [] },
  { name: "tags: list", call: c => c.tags.list(), method: "GET", url: "/api/v1/tags", answer: [] },
  { name: "tags: list one connection's tags", call: c => c.tags.list({ serverId: "s1", tree: "tags" }), method: "GET", url: "/api/v1/tags?serverId=s1&producerInstanceId=s1&tree=tags", answer: [] },
  { name: "tags: list a folder", call: c => c.tags.listChildren("[P]A"), method: "GET", url: "/api/v1/tags?parentPath=%5BP%5DA", answer: [] },
  { name: "tags: list the top", call: c => c.tags.listChildren(null), method: "GET", url: "/api/v1/tags?parentPath=null", answer: [] },
  { name: "tags: list a folder's tags on one connection", call: c => c.tags.listChildren("[P]A", "s1"), method: "GET", url: "/api/v1/tags?parentPath=%5BP%5DA&serverId=s1&producerInstanceId=s1", answer: [] },
  {
    name: "tags: list a folder of the types tree on one connection",
    call: c => c.tags.listChildren("[P]", { serverId: "s1", tree: "types" }),
    method: "GET",
    url: "/api/v1/tags?parentPath=%5BP%5D&serverId=s1&producerInstanceId=s1&tree=types",
    answer: [],
  },
  { name: "tags: get", call: c => c.tags.get("t1"), method: "GET", url: "/api/v1/tags/t1" },
  { name: "tags: update", call: c => c.tags.update("t1", { name: "N" }), method: "PATCH", url: "/api/v1/tags/t1", body: { name: "N" } },
  { name: "tags: put a tag back on the gateway's history default", call: c => c.tags.update("t1", { history: null }), method: "PATCH", url: "/api/v1/tags/t1", body: { history: null } },
  {
    name: "tags: give a tag history settings",
    call: c => c.tags.update("t1", { history: { ...DEFAULT_TAG_HISTORY, minTimeMs: 5000 } }),
    method: "PATCH",
    url: "/api/v1/tags/t1",
    body: { history: { ...DEFAULT_TAG_HISTORY, minTimeMs: 5000 } },
  },
  { name: "tags: delete", call: c => c.tags.delete("t1"), method: "DELETE", url: "/api/v1/tags/t1" },
  { name: "tags: restart", call: c => c.tags.restart("t1"), method: "POST", url: "/api/v1/tags/t1/restart" },
  { name: "tags: move", call: c => c.tags.move("t1", "[P]A"), method: "POST", url: "/api/v1/tags/t1/move", body: { newParentPath: "[P]A" } },
  { name: "tags: move to the top", call: c => c.tags.move("t1", null), method: "POST", url: "/api/v1/tags/t1/move", body: { newParentPath: null } },
  { name: "tags: copy beside itself", call: c => c.tags.copy("t1", { newName: "X" }), method: "POST", url: "/api/v1/tags/t1/copy", body: { newName: "X", targetParentPath: null } },
  { name: "tags: copy elsewhere", call: c => c.tags.copy("t1", { newName: "X", targetParentPath: "[P]B" }), method: "POST", url: "/api/v1/tags/t1/copy", body: { newName: "X", targetParentPath: "[P]B" } },
  { name: "tags: export, with the path escaped", call: c => c.tags.export("[P]A.B"), method: "GET", url: "/api/v1/tags/export?path=%5BP%5DA.B" },
  {
    name: "tags: import",
    call: c => c.tags.importTags("[P]A", { tags: [{ path: "x", kind: "memory" }] } as never),
    method: "POST",
    url: "/api/v1/tags/import",
    body: { targetPath: "[P]A", data: { tags: [{ path: "x", kind: "memory" }] } },
  },
  { name: "tags: create a memory tag as given", call: c => c.tags.create({ path: "[P]M", name: "M", kind: "memory" }), method: "POST", url: "/api/v1/tags", body: { path: "[P]M", name: "M", kind: "memory" } },
];

const alarmRoutes: Route[] = [
  { name: "alarms: list", call: c => c.alarms.list(), method: "GET", url: "/api/v1/alarms" },
  { name: "alarms: list a tag's, with the id escaped", call: c => c.alarms.listForTag("tag/1"), method: "GET", url: "/api/v1/tags/tag%2F1/alarms" },
  { name: "alarms: create on a tag", call: c => c.alarms.create("t1", { name: "High" } as never), method: "POST", url: "/api/v1/tags/t1/alarms", body: { name: "High" } },
  { name: "alarms: get", call: c => c.alarms.get("a 1"), method: "GET", url: "/api/v1/alarms/a%201" },
  { name: "alarms: update", call: c => c.alarms.update("a1", { name: "Low" } as never), method: "PUT", url: "/api/v1/alarms/a1", body: { name: "Low" } },
  { name: "alarms: delete", call: c => c.alarms.delete("a1"), method: "DELETE", url: "/api/v1/alarms/a1" },
  { name: "alarms: active", call: c => c.alarms.active(), method: "GET", url: "/api/v1/alarms/active" },
  {
    name: "alarms: history keeps the filters that are set, zero included",
    call: c => c.alarms.history({ tagId: "t1", from: 0, limit: 50, to: undefined }),
    method: "GET",
    url: "/api/v1/alarms/history?tagId=t1&from=0&limit=50",
  },
  { name: "alarms: shelve", call: c => c.alarms.shelve("a1", 60_000), method: "POST", url: "/api/v1/alarms/a1/shelve", body: { durationMs: 60_000 } },
  { name: "alarms: unshelve", call: c => c.alarms.unshelve("a1"), method: "POST", url: "/api/v1/alarms/a1/unshelve" },
  { name: "alarms: acknowledge the occurrence on show", call: c => c.alarms.acknowledge("a1", "o1"), method: "POST", url: "/api/v1/alarms/a1/acknowledge", body: { occurrenceId: "o1" } },
  { name: "alarms: acknowledge with no occurrence", call: c => c.alarms.acknowledge("a1"), method: "POST", url: "/api/v1/alarms/a1/acknowledge", body: { occurrenceId: null } },
  { name: "alarms: acknowledge with a null occurrence", call: c => c.alarms.acknowledge("a1", null), method: "POST", url: "/api/v1/alarms/a1/acknowledge", body: { occurrenceId: null } },
];

const moduleRoutes: Route[] = [
  { name: "modules: what each one costs the gateway", call: c => c.moduleUsage(), method: "GET", url: "/api/v1/runtime/modules/usage" },
  { name: "historian: points", call: c => c.historian.points({ path: "[P]A", start: 1, end: 2 }), method: "GET", url: `${HISTORIAN}/points?path=%5BP%5DA&start=1&end=2` },
  {
    name: "historian: points, a page at a time",
    call: c => c.historian.points({ path: "A", start: 1, end: 2, limit: 100, cursor: "abc" }),
    method: "GET",
    url: `${HISTORIAN}/points?path=A&start=1&end=2&limit=100&cursor=abc`,
  },
  { name: "historian: buckets", call: c => c.historian.buckets({ path: "A", start: 1, end: 2, buckets: 50 }), method: "GET", url: `${HISTORIAN}/buckets?path=A&start=1&end=2&buckets=50` },
  { name: "historian: buckets, as many as the gateway chooses", call: c => c.historian.buckets({ path: "A", start: 1, end: 2 }), method: "GET", url: `${HISTORIAN}/buckets?path=A&start=1&end=2` },
  { name: "historian: settings", call: c => c.historian.settings(), method: "GET", url: `${HISTORIAN}/settings` },
  { name: "historian: change settings", call: c => c.historian.updateSettings({ retentionDays: 30 }), method: "PUT", url: `${HISTORIAN}/settings`, body: { retentionDays: 30 } },
  {
    name: "historian: change retention and the cleanup schedule",
    call: c => c.historian.updateSettings({ retentionDays: 30, cleanup: { mode: "daily", everyHours: 24, at: "03:00" } }),
    method: "PUT",
    url: `${HISTORIAN}/settings`,
    body: { retentionDays: 30, cleanup: { mode: "daily", everyHours: 24, at: "03:00" } },
  },
  { name: "historian: clean up now", call: c => c.historian.cleanUp(), method: "POST", url: `${HISTORIAN}/cleanup` },
  { name: "history: the gateway's default for tags without settings", call: c => c.history.settings(), method: "GET", url: "/api/v1/history/settings" },
  { name: "history: change the default", call: c => c.history.updateSettings({ recordUnconfigured: false }), method: "PUT", url: "/api/v1/history/settings", body: { recordUnconfigured: false } },
  { name: "history: where history can be stored", call: c => c.history.targets(), method: "GET", url: "/api/v1/history/targets" },
  {
    name: "history: change a database's retention and schedule, the id escaped",
    call: c => c.history.updateTargetSettings("db 1", { retentionDays: 0, cleanup: { mode: "every", everyHours: 6, at: "03:00" } }),
    method: "PUT",
    url: "/api/v1/history/targets/db%201/settings",
    body: { retentionDays: 0, cleanup: { mode: "every", everyHours: 6, at: "03:00" } },
  },
  { name: "history: change only a database's retention", call: c => c.history.updateTargetSettings("db1", { retentionDays: 90 }), method: "PUT", url: "/api/v1/history/targets/db1/settings", body: { retentionDays: 90 } },
  { name: "history: clean up a database now", call: c => c.history.cleanUpTarget("db1"), method: "POST", url: "/api/v1/history/targets/db1/cleanup" },

  { name: "scripts: list jobs", call: c => c.cron.jobs.list(), method: "GET", url: `${CRON}/jobs` },
  { name: "scripts: get a job", call: c => c.cron.jobs.get("j 1"), method: "GET", url: `${CRON}/jobs/j%201` },
  { name: "scripts: create a job", call: c => c.cron.jobs.create({ name: "J" } as never), method: "POST", url: `${CRON}/jobs`, body: { name: "J" } },
  { name: "scripts: update a job", call: c => c.cron.jobs.update("j1", { name: "K" } as never), method: "PUT", url: `${CRON}/jobs/j1`, body: { name: "K" } },
  { name: "scripts: delete a job", call: c => c.cron.jobs.delete("j1"), method: "DELETE", url: `${CRON}/jobs/j1` },
  { name: "scripts: run a job now", call: c => c.cron.jobs.run("j1"), method: "POST", url: `${CRON}/jobs/j1/run` },
  { name: "scripts: list runs", call: c => c.cron.runs.list(), method: "GET", url: `${CRON}/runs` },
  {
    name: "scripts: list runs with every filter, zero included",
    call: c => c.cron.runs.list({ job: "j1", outcome: "failed" as never, before: 0, limit: 20 }),
    method: "GET",
    url: `${CRON}/runs?job=j1&outcome=failed&before=0&limit=20`,
  },
  { name: "scripts: get a run", call: c => c.cron.runs.get(7), method: "GET", url: `${CRON}/runs/7` },
  { name: "scripts: preview a schedule", call: c => c.cron.preview("0 * * * *", "UTC"), method: "GET", url: `${CRON}/preview?schedule=0+*+*+*+*&timeZone=UTC&count=5` },
  { name: "scripts: preview more of a schedule", call: c => c.cron.preview("0 * * * *", "UTC", 12), method: "GET", url: `${CRON}/preview?schedule=0+*+*+*+*&timeZone=UTC&count=12` },

  { name: "broker: settings", call: c => c.mqttBroker.settings.get(), method: "GET", url: `${BROKER}/settings` },
  { name: "broker: change settings", call: c => c.mqttBroker.settings.update({ port: 1883 } as never), method: "PUT", url: `${BROKER}/settings`, body: { port: 1883 } },
  { name: "broker: publishing", call: c => c.mqttBroker.publishing.get(), method: "GET", url: `${BROKER}/publishing` },
  { name: "broker: change publishing", call: c => c.mqttBroker.publishing.update({ enabled: true } as never), method: "PUT", url: `${BROKER}/publishing`, body: { enabled: true } },
  { name: "broker: list logins", call: c => c.mqttBroker.users.list(), method: "GET", url: `${BROKER}/users` },
  { name: "broker: add a login", call: c => c.mqttBroker.users.create({ name: "u" } as never), method: "POST", url: `${BROKER}/users`, body: { name: "u" } },
  { name: "broker: change a login, with its name escaped", call: c => c.mqttBroker.users.update("a b", { enabled: false } as never), method: "PUT", url: `${BROKER}/users/a%20b`, body: { enabled: false } },
  { name: "broker: remove a login", call: c => c.mqttBroker.users.delete("a b"), method: "DELETE", url: `${BROKER}/users/a%20b` },
  { name: "broker: clients", call: c => c.mqttBroker.clients(), method: "GET", url: `${BROKER}/clients` },
  { name: "broker: read the certificate", call: c => c.mqttBroker.tls.get(), method: "GET", url: `${BROKER}/tls` },
  { name: "broker: set the certificate", call: c => c.mqttBroker.tls.set("CERT", "KEY"), method: "PUT", url: `${BROKER}/tls`, body: { certificate: "CERT", privateKey: "KEY" } },
  { name: "broker: remove the certificate", call: c => c.mqttBroker.tls.remove(), method: "DELETE", url: `${BROKER}/tls` },

  { name: "modbus server: settings", call: c => c.modbusServer.settings.get(), method: "GET", url: `${MODBUS}/settings` },
  { name: "modbus server: change settings", call: c => c.modbusServer.settings.update({ port: 502 } as never), method: "PUT", url: `${MODBUS}/settings`, body: { port: 502 } },
  { name: "modbus server: the register map", call: c => c.modbusServer.map.list(), method: "GET", url: `${MODBUS}/map` },
  { name: "modbus server: add a row", call: c => c.modbusServer.map.create({ address: 1 } as never), method: "POST", url: `${MODBUS}/map`, body: { address: 1 } },
  { name: "modbus server: change a row", call: c => c.modbusServer.map.update("r 1", { address: 2 } as never), method: "PUT", url: `${MODBUS}/map/r%201`, body: { address: 2 } },
  { name: "modbus server: remove a row", call: c => c.modbusServer.map.delete("r1"), method: "DELETE", url: `${MODBUS}/map/r1` },
  { name: "modbus server: lay out rows", call: c => c.modbusServer.map.layout({ start: 0 } as never), method: "POST", url: `${MODBUS}/map/layout`, body: { start: 0 } },
  { name: "modbus server: clients", call: c => c.modbusServer.clients(), method: "GET", url: `${MODBUS}/clients` },
];

const driverRoutes: Route[] = [
  { name: "drivers: status, with the module id escaped", call: c => c.drivers.status("a/b"), method: "GET", url: "/api/v1/modules/a%2Fb/status" },
  { name: "drivers: the setup for a connection", call: c => c.drivers.setup("m", "c 1"), method: "GET", url: "/api/v1/modules/m/connections/c%201/setup" },
  { name: "drivers: list connections", call: c => c.drivers.connections.list("m"), method: "GET", url: "/api/v1/modules/m/connections" },
  { name: "drivers: get a connection", call: c => c.drivers.connections.get("m", "c 1"), method: "GET", url: "/api/v1/modules/m/connections/c%201" },
  { name: "drivers: create a connection", call: c => c.drivers.connections.create("m", { name: "C" } as never), method: "POST", url: "/api/v1/modules/m/connections", body: { name: "C" } },
  { name: "drivers: update a connection", call: c => c.drivers.connections.update("m", "c1", { name: "D" } as never), method: "PUT", url: "/api/v1/modules/m/connections/c1", body: { name: "D" } },
  { name: "drivers: delete a connection", call: c => c.drivers.connections.delete("m", "c1"), method: "DELETE", url: "/api/v1/modules/m/connections/c1" },
  { name: "drivers: test a connection", call: c => c.drivers.connections.test("m", "c1"), method: "POST", url: "/api/v1/modules/m/connections/c1/test" },
  { name: "drivers: tags of a connection", call: c => c.drivers.connections.tags("m", "c1"), method: "GET", url: "/api/v1/modules/m/connections/c1/tags" },
  { name: "drivers: browse the top", call: c => c.drivers.browse("m", "c1"), method: "POST", url: "/api/v1/modules/m/connections/c1/browse", body: { parentId: null, options: null } },
  {
    name: "drivers: browse a node with options",
    call: c => c.drivers.browse("m", "c1", "n1", { depth: 2 }),
    method: "POST",
    url: "/api/v1/modules/m/connections/c1/browse",
    body: { parentId: "n1", options: { depth: 2 } },
  },
  { name: "drivers: discover tags", call: c => c.drivers.discover("m", "c1", ["a", "b"]), method: "POST", url: "/api/v1/modules/m/connections/c1/discover", body: { sourceIds: ["a", "b"], targetPath: null, options: null } },
  {
    name: "drivers: discover tags into a folder",
    call: c => c.drivers.discover("m", "c1", ["a"], "[P]Area", { scan: true }),
    method: "POST",
    url: "/api/v1/modules/m/connections/c1/discover",
    body: { sourceIds: ["a"], targetPath: "[P]Area", options: { scan: true } },
  },
  { name: "opc servers: read a node, with its id escaped", call: c => c.opc.readNode("s1", "ns=2;s=A B"), method: "GET", url: `${OPC}/servers/s1/read?nodeId=ns%3D2%3Bs%3DA%20B` },
  { name: "opc servers: the type of a node", call: c => c.opc.getTypeRef("s1", "ns=2;i=1"), method: "GET", url: `${OPC}/servers/s1/typeref?nodeId=ns%3D2%3Bi%3D1` },
  {
    name: "opc servers: create keeps the address in the connection's settings",
    call: c => c.opc.create({ name: "PLC", url: "opc.tcp://plc:4840" }),
    method: "POST",
    url: `${OPC}/connections`,
    body: { name: "PLC", configuration: { url: "opc.tcp://plc:4840" } },
    answer: connection,
  },
  { name: "opc servers: rename leaves the address alone", call: c => c.opc.update("s1", { name: "B" }), method: "PUT", url: `${OPC}/connections/s1`, body: { name: "B" }, answer: connection },
  {
    name: "opc servers: change the address",
    call: c => c.opc.update("s1", { url: "opc.tcp://other:4840", enabled: false }),
    method: "PUT",
    url: `${OPC}/connections/s1`,
    body: { enabled: false, configuration: { url: "opc.tcp://other:4840" } },
    answer: connection,
  },
  { name: "opc servers: delete", call: c => c.opc.delete("s1"), method: "DELETE", url: `${OPC}/connections/s1` },
  { name: "mqtt brokers: set the topics to scan", call: c => c.mqtt.setScanTopics("m1", ["a/#", "b/+"]), method: "PUT", url: `${MQTT}/servers/m1/browse`, body: { topics: ["a/#", "b/+"] } },
  {
    name: "mqtt brokers: create sends QoS 0 unless told otherwise",
    call: c => c.mqtt.create({ name: "B", url: "mqtt://broker" }),
    method: "POST",
    url: `${MQTT}/connections`,
    body: { name: "B", configuration: { url: "mqtt://broker", qos: 0 } },
    answer: connection,
  },
  {
    name: "mqtt brokers: create with every setting",
    call: c => c.mqtt.create({
      name: "B", url: "mqtts://broker", username: "u", password: null, clientId: "x", qos: 1, enabled: false,
      protocolVersion: "3.1.1", trustAnyCertificate: true,
    }),
    method: "POST",
    url: `${MQTT}/connections`,
    body: {
      name: "B",
      enabled: false,
      configuration: { url: "mqtts://broker", username: "u", password: null, clientId: "x", qos: 1, protocolVersion: "3.1.1", trustAnyCertificate: true },
    },
    answer: connection,
  },
  { name: "mqtt brokers: rename sends no settings", call: c => c.mqtt.update("m1", { name: "N" }), method: "PUT", url: `${MQTT}/connections/m1`, body: { name: "N" }, answer: connection },
  {
    name: "mqtt brokers: change only what is named, even to null or zero",
    call: c => c.mqtt.update("m1", { qos: 0, password: null }),
    method: "PUT",
    url: `${MQTT}/connections/m1`,
    body: { configuration: { qos: 0, password: null } },
    answer: connection,
  },
  { name: "mqtt brokers: delete", call: c => c.mqtt.delete("m1"), method: "DELETE", url: `${MQTT}/connections/m1` },
];

const adminRoutes: Route[] = [
  { name: "users: list", call: c => c.users.list(), method: "GET", url: "/api/v1/admin/users" },
  { name: "users: set a role", call: c => c.users.setRole("u1", "engineer"), method: "PATCH", url: "/api/v1/admin/users/u1", body: { role: "engineer" } },
  { name: "users: set the roles, with the id escaped", call: c => c.users.setRoles("u 1", ["viewer", "r2"]), method: "PUT", url: "/api/v1/admin/users/u%201/roles", body: { roles: ["viewer", "r2"] } },
  { name: "users: create with roles", call: c => c.users.create({ email: "a@b.c", name: "A", password: "pw", roles: ["operator"] }), method: "POST", url: "/api/v1/admin/users", body: { email: "a@b.c", name: "A", password: "pw", roles: ["operator"] } },
  { name: "users: delete", call: c => c.users.delete("u1"), method: "DELETE", url: "/api/v1/admin/users/u1" },
  { name: "whoami", call: c => c.whoami(), method: "GET", url: "/api/v1/whoami" },
  { name: "roles: the capabilities", call: c => c.roles.capabilities(), method: "GET", url: "/api/v1/admin/permissions", answer: { capabilities: [] } },
  { name: "roles: list", call: c => c.roles.list(), method: "GET", url: "/api/v1/admin/roles" },
  { name: "roles: get, with the id escaped", call: c => c.roles.get("a b"), method: "GET", url: "/api/v1/admin/roles/a%20b" },
  {
    name: "roles: create, from another role",
    call: c => c.roles.create({ name: "Line A", rules: [{ effect: "allow", capability: "tag.read", scope: "" }], copyFrom: "viewer" }),
    method: "POST",
    url: "/api/v1/admin/roles",
    body: { name: "Line A", rules: [{ effect: "allow", capability: "tag.read", scope: "" }], copyFrom: "viewer" },
  },
  { name: "roles: update replaces the rules", call: c => c.roles.update("r1", { name: "B", description: "d", rules: [] }), method: "PUT", url: "/api/v1/admin/roles/r1", body: { name: "B", description: "d", rules: [] } },
  { name: "roles: update with a colour", call: c => c.roles.update("r1", { name: "B", color: "#14b8a6", rules: [] }), method: "PUT", url: "/api/v1/admin/roles/r1", body: { name: "B", color: "#14b8a6", rules: [] } },
  { name: "roles: reorder, highest first", call: c => c.roles.reorder(["admin", "r1", "viewer"]), method: "PUT", url: "/api/v1/admin/roles/order", body: { ids: ["admin", "r1", "viewer"] }, answer: [] },
  { name: "roles: what a role comes to", call: c => c.roles.effective({ roleId: "r 1" }), method: "GET", url: "/api/v1/admin/access/effective?roleId=r+1", answer: { subject: {}, capabilities: [] } },
  { name: "roles: what a person comes to", call: c => c.roles.effective({ userId: "u1" }), method: "GET", url: "/api/v1/admin/access/effective?userId=u1", answer: { subject: {}, capabilities: [] } },
  { name: "users: impersonate, with the id escaped", call: c => c.users.impersonate("u 1"), method: "POST", url: "/api/v1/admin/users/u%201/impersonate" },
  { name: "impersonation: stop", call: c => c.impersonation.stop(), method: "POST", url: "/api/auth/stop-impersonating" },
  { name: "impersonation: the log", call: c => c.impersonation.log(20), method: "GET", url: "/api/v1/admin/impersonations?limit=20", answer: [] },
  { name: "api keys: delete for good", call: c => c.apiKeys.delete("k1"), method: "DELETE", url: "/api/v1/admin/api-keys/k1?permanent=true" },
  { name: "roles: delete", call: c => c.roles.delete("r1"), method: "DELETE", url: "/api/v1/admin/roles/r1" },
  { name: "roles: delete and unassign", call: c => c.roles.delete("r1", { unassign: true }), method: "DELETE", url: "/api/v1/admin/roles/r1?unassign=true" },
  { name: "access check for a person at a path", call: c => c.roles.check({ userId: "u1", capability: "tag.write", path: "[P]A.B" }), method: "GET", url: "/api/v1/admin/access/check?userId=u1&capability=tag.write&path=%5BP%5DA.B" },
  { name: "access check for a key without a path", call: c => c.roles.check({ keyId: "k1", capability: "tag.read" }), method: "GET", url: "/api/v1/admin/access/check?keyId=k1&capability=tag.read" },
  { name: "access at a tag", call: c => c.roles.tagAccess("[P]A B.C"), method: "GET", url: "/api/v1/admin/access/tag?path=%5BP%5DA+B.C", answer: { path: "[P]A B.C", roles: [] } },
  {
    name: "access at a tag, set for roles",
    call: c => c.roles.setTagAccess("[P]A.B", [{ roleId: "operator", effect: "deny", capability: "tag.write" }]),
    method: "PUT",
    url: "/api/v1/admin/access/tag",
    body: { path: "[P]A.B", rules: [{ roleId: "operator", effect: "deny", capability: "tag.write" }] },
    answer: { path: "[P]A.B", roles: [] },
  },
  { name: "audit: tag writes with the filters that are set", call: c => c.audit.tagWrites({ tag: "[P]A", before: 0, limit: 5 }), method: "GET", url: "/api/v1/admin/audit/tag-writes?tag=%5BP%5DA&before=0&limit=5" },
  { name: "logs: only the filters that have a value", call: c => c.logs.list({ level: "error", search: "", limit: 50 }), method: "GET", url: "/api/v1/admin/logs?level=error&limit=50" },
  { name: "api keys: list", call: c => c.apiKeys.list(), method: "GET", url: "/api/v1/admin/api-keys" },
  { name: "api keys: create", call: c => c.apiKeys.create({ name: "K", roles: ["viewer", "r2"], expiresInDays: 30 }), method: "POST", url: "/api/v1/admin/api-keys", body: { name: "K", roles: ["viewer", "r2"], expiresInDays: 30 } },
  { name: "api keys: revoke", call: c => c.apiKeys.revoke("k1"), method: "DELETE", url: "/api/v1/admin/api-keys/k1" },
  { name: "script console: a dry run unless told otherwise", call: c => c.scriptConsole.run("x"), method: "POST", url: "/api/v1/admin/script-console", body: { source: "x", dryRun: true } },
  { name: "script console: apply for real", call: c => c.scriptConsole.run("x", false), method: "POST", url: "/api/v1/admin/script-console", body: { source: "x", dryRun: false } },
  { name: "restore: status", call: c => c.restore.status(), method: "GET", url: "/api/v1/admin/restore" },
  { name: "restore: cancel", call: c => c.restore.cancel(), method: "DELETE", url: "/api/v1/admin/restore" },
  { name: "backup schedule: read everything", call: c => c.backupSchedule.get(), method: "GET", url: "/api/v1/admin/backup-schedule" },
  {
    name: "backup schedule: save the schedule",
    call: c => c.backupSchedule.save({ enabled: true, frequency: { kind: "daily", time: "02:00" }, keep: 14, passphrase: "a long enough passphrase" }),
    method: "PUT",
    url: "/api/v1/admin/backup-schedule",
    body: { enabled: true, frequency: { kind: "daily", time: "02:00" }, keep: 14, passphrase: "a long enough passphrase" },
  },
  { name: "backup schedule: add a destination", call: c => c.backupSchedule.addDestination({ name: "Share", kind: "folder", enabled: true, encrypt: false, path: "/mnt/nas" }), method: "POST", url: "/api/v1/admin/backup-schedule/destinations", body: { name: "Share", kind: "folder", enabled: true, encrypt: false, path: "/mnt/nas" } },
  { name: "backup schedule: change a destination", call: c => c.backupSchedule.updateDestination("d 1", { name: "Share", kind: "folder", enabled: true, encrypt: false, path: "/mnt/nas" }), method: "PUT", url: "/api/v1/admin/backup-schedule/destinations/d%201", body: { name: "Share", kind: "folder", enabled: true, encrypt: false, path: "/mnt/nas" } },
  { name: "backup schedule: remove a destination", call: c => c.backupSchedule.deleteDestination("d1"), method: "DELETE", url: "/api/v1/admin/backup-schedule/destinations/d1" },
  { name: "backup schedule: test a destination", call: c => c.backupSchedule.testDestination("d1"), method: "POST", url: "/api/v1/admin/backup-schedule/destinations/d1/test" },
  { name: "backup schedule: the copies at a destination", call: c => c.backupSchedule.files("d1"), method: "GET", url: "/api/v1/admin/backup-schedule/destinations/d1/files" },
  { name: "backup schedule: restore a copy from a destination", call: c => c.backupSchedule.restoreFrom("d1", "scadex-backup-50fa20b6-20261119-020000.zip.enc", "a long enough passphrase"), method: "POST", url: "/api/v1/admin/backup-schedule/destinations/d1/restore", body: { name: "scadex-backup-50fa20b6-20261119-020000.zip.enc", passphrase: "a long enough passphrase" } },
  { name: "backup schedule: restore a copy with the saved passphrase", call: c => c.backupSchedule.restoreFrom("d1", "scadex-backup-50fa20b6-20261119-020000.zip"), method: "POST", url: "/api/v1/admin/backup-schedule/destinations/d1/restore", body: { name: "scadex-backup-50fa20b6-20261119-020000.zip" } },
  { name: "backup schedule: make a backup now", call: c => c.backupSchedule.run(), method: "POST", url: "/api/v1/admin/backup-schedule/run" },
  { name: "event streams: list", call: c => c.eventStreams.list(), method: "GET", url: "/api/v1/admin/event-streams" },
  { name: "event streams: create", call: c => c.eventStreams.create({ name: "S" } as never), method: "POST", url: "/api/v1/admin/event-streams", body: { name: "S" } },
  { name: "event streams: update", call: c => c.eventStreams.update("e1", { name: "T" } as never), method: "PUT", url: "/api/v1/admin/event-streams/e1", body: { name: "T" } },
  { name: "event streams: delete", call: c => c.eventStreams.delete("e1"), method: "DELETE", url: "/api/v1/admin/event-streams/e1" },
  { name: "event streams: test", call: c => c.eventStreams.test("e1"), method: "POST", url: "/api/v1/admin/event-streams/e1/test" },
  { name: "event streams: the last 100 deliveries", call: c => c.eventStreams.deliveries(), method: "GET", url: "/api/v1/admin/event-streams/deliveries?limit=100" },
  { name: "event streams: fewer deliveries", call: c => c.eventStreams.deliveries(5), method: "GET", url: "/api/v1/admin/event-streams/deliveries?limit=5" },
  { name: "alarm pipelines: list", call: c => c.alarmPipelines.list(), method: "GET", url: "/api/v1/admin/alarm-pipelines" },
  { name: "alarm pipelines: create", call: c => c.alarmPipelines.create({ name: "P" } as never), method: "POST", url: "/api/v1/admin/alarm-pipelines", body: { name: "P" } },
  { name: "alarm pipelines: update", call: c => c.alarmPipelines.update("p1", { name: "Q" } as never), method: "PUT", url: "/api/v1/admin/alarm-pipelines/p1", body: { name: "Q" } },
  { name: "alarm pipelines: delete", call: c => c.alarmPipelines.delete("p1"), method: "DELETE", url: "/api/v1/admin/alarm-pipelines/p1" },
  { name: "alarm pipelines: test", call: c => c.alarmPipelines.test("p1"), method: "POST", url: "/api/v1/admin/alarm-pipelines/p1/test" },
  { name: "alarm pipelines: deliveries", call: c => c.alarmPipelines.deliveries(), method: "GET", url: "/api/v1/admin/alarm-pipelines/deliveries?limit=100" },
  { name: "reports: list", call: c => c.reports.list(), method: "GET", url: "/api/v1/reports" },
  { name: "reports: get", call: c => c.reports.get("r1"), method: "GET", url: "/api/v1/reports/r1" },
  { name: "reports: create", call: c => c.reports.create({ name: "R" } as never), method: "POST", url: "/api/v1/reports", body: { name: "R" } },
  { name: "reports: update", call: c => c.reports.update("r1", { name: "S" } as never), method: "PUT", url: "/api/v1/reports/r1", body: { name: "S" } },
  { name: "reports: delete", call: c => c.reports.delete("r1"), method: "DELETE", url: "/api/v1/reports/r1" },
  { name: "identity providers: list", call: c => c.identityProviders.list(), method: "GET", url: "/api/v1/admin/identity-providers" },
  { name: "identity providers: create", call: c => c.identityProviders.create({ name: "I" } as never), method: "POST", url: "/api/v1/admin/identity-providers", body: { name: "I" } },
  { name: "identity providers: update", call: c => c.identityProviders.update("i1", { name: "J" } as never), method: "PUT", url: "/api/v1/admin/identity-providers/i1", body: { name: "J" } },
  { name: "identity providers: delete", call: c => c.identityProviders.delete("i1"), method: "DELETE", url: "/api/v1/admin/identity-providers/i1" },
  { name: "identity providers: test", call: c => c.identityProviders.test("i1"), method: "POST", url: "/api/v1/admin/identity-providers/i1/test" },
  { name: "login providers: needs no sign-in, so it is under /api/auth", call: c => c.loginProviders(), method: "GET", url: "/api/auth/idp" },
  { name: "clients: list", call: c => c.clients.list(), method: "GET", url: "/api/v1/admin/clients" },
  { name: "clients: subscriptions, with the id escaped", call: c => c.clients.subscriptions("c 1"), method: "GET", url: "/api/v1/admin/clients/c%201/subscriptions" },
  { name: "databases: engines", call: c => c.databases.engines(), method: "GET", url: "/api/v1/admin/databases/engines" },
  { name: "databases: list", call: c => c.databases.list(), method: "GET", url: "/api/v1/admin/databases" },
  { name: "databases: create", call: c => c.databases.create({ name: "D" } as never), method: "POST", url: "/api/v1/admin/databases", body: { name: "D" } },
  { name: "databases: update", call: c => c.databases.update("d 1", { name: "E" } as never), method: "PUT", url: "/api/v1/admin/databases/d%201", body: { name: "E" } },
  { name: "databases: delete", call: c => c.databases.delete("d 1"), method: "DELETE", url: "/api/v1/admin/databases/d%201" },
  { name: "databases: test settings as given", call: c => c.databases.test({ id: "d1", host: "h" } as never), method: "POST", url: "/api/v1/admin/databases/test", body: { id: "d1", host: "h" } },
  { name: "databases: check a saved connection", call: c => c.databases.check("d1"), method: "POST", url: "/api/v1/admin/databases/d1/check" },
  { name: "storage: list", call: c => c.storage.list(), method: "GET", url: "/api/v1/admin/storage" },
  { name: "storage: keep a kind of record in a database", call: c => c.storage.set("audit" as never, "c1"), method: "PUT", url: "/api/v1/admin/storage/audit", body: { connectionId: "c1" } },
  { name: "storage: keep it in the gateway again", call: c => c.storage.set("audit" as never, null), method: "PUT", url: "/api/v1/admin/storage/audit", body: { connectionId: null } },
  { name: "diagnostics: get", call: c => c.diagnostics.get(), method: "GET", url: "/api/v1/admin/diagnostics" },
  { name: "diagnostics: health", call: c => c.diagnostics.health(), method: "GET", url: "/api/v1/runtime/health" },
  { name: "setup: does the gateway need its first account", call: c => c.admin.checkSetup(), method: "GET", url: "/api/v1/admin/setup" },
];

const screenRoutes: Route[] = [
  { name: "dashboards: list", call: c => c.dashboards.list(), method: "GET", url: "/api/v1/dashboards" },
  { name: "dashboards: get, with the id escaped", call: c => c.dashboards.get("d 1"), method: "GET", url: "/api/v1/dashboards/d%201" },
  { name: "dashboards: create", call: c => c.dashboards.create({ name: "D" } as never), method: "POST", url: "/api/v1/dashboards", body: { name: "D" } },
  { name: "dashboards: update", call: c => c.dashboards.update("d1", { name: "E" } as never), method: "PUT", url: "/api/v1/dashboards/d1", body: { name: "E" } },
  { name: "dashboards: delete", call: c => c.dashboards.delete("d1"), method: "DELETE", url: "/api/v1/dashboards/d1" },
  { name: "dashboards: run a panel's saved query", call: c => c.dashboards.query("d1", { panelId: "p1" } as never), method: "POST", url: "/api/v1/dashboards/d1/query", body: { panelId: "p1" } },
  { name: "dashboards: preview SQL", call: c => c.dashboards.preview({ sql: "select 1" } as never), method: "POST", url: "/api/v1/dashboards/query/preview", body: { sql: "select 1" } },
  { name: "dashboards: connections", call: c => c.dashboards.connections(), method: "GET", url: "/api/v1/dashboards/connections" },
  { name: "dashboards: a connection's schema", call: c => c.dashboards.schema("c 1"), method: "GET", url: "/api/v1/dashboards/connections/c%201/schema" },
  { name: "views: list", call: c => c.views.list(), method: "GET", url: "/api/v1/views" },
  { name: "views: list with their bodies", call: c => c.views.list(true), method: "GET", url: "/api/v1/views?withBody=true" },
  { name: "views: list one type", call: c => c.views.list(false, "code"), method: "GET", url: "/api/v1/views?type=code" },
  { name: "views: the live release", call: c => c.views.release("v1"), method: "GET", url: "/api/v1/views/v1/release" },
  { name: "views: publish", call: c => c.views.publish("v1", { baseUpdatedAt: "t", code: "x", css: "", compiler: "c" }), method: "POST", url: "/api/v1/views/v1/releases", body: { baseUpdatedAt: "t", code: "x", css: "", compiler: "c" } },
  { name: "views: withdraw", call: c => c.views.withdraw("v1"), method: "DELETE", url: "/api/v1/views/v1/release" },
  { name: "views: get", call: c => c.views.get("v1"), method: "GET", url: "/api/v1/views/v1" },
  { name: "views: create", call: c => c.views.create({ name: "V", folder: "A" }), method: "POST", url: "/api/v1/views", body: { name: "V", folder: "A" } },
  { name: "views: update details", call: c => c.views.update("v1", { description: "d" }), method: "PATCH", url: "/api/v1/views/v1", body: { description: "d" } },
  { name: "views: delete", call: c => c.views.delete("v1"), method: "DELETE", url: "/api/v1/views/v1" },
  {
    name: "views: save says which version it started from",
    call: c => c.views.save("v1", { components: [], baseUpdatedAt: "2026-01-01T00:00:00Z" }),
    method: "PUT",
    url: "/api/v1/views/v1",
    body: { components: [], baseUpdatedAt: "2026-01-01T00:00:00Z" },
  },
  { name: "views: presence", call: c => c.views.presence("v1"), method: "POST", url: "/api/v1/views/v1/presence" },
  { name: "views: opened", call: c => c.views.opened("v1", "tab"), method: "POST", url: "/api/v1/views/v1/open", body: { tab: "tab" } },
  { name: "views: closed", call: c => c.views.closed("v1", "tab"), method: "DELETE", url: "/api/v1/views/v1/open", body: { tab: "tab" } },
  { name: "views: leave", call: c => c.views.leave("v1"), method: "DELETE", url: "/api/v1/views/v1/presence" },
  { name: "views: replace components", call: c => c.views.replaceComponents("v1", [{ localId: "a" }] as never), method: "PUT", url: "/api/v1/views/v1/components", body: [{ localId: "a" }] },
  { name: "views: list folders", call: c => c.views.folders.list(), method: "GET", url: "/api/v1/views/folders" },
  { name: "views: create a folder", call: c => c.views.folders.create("A/B"), method: "POST", url: "/api/v1/views/folders", body: { path: "A/B" } },
  { name: "start screens: list what this user may see", call: c => c.startScreens.list(), method: "GET", url: "/api/v1/start-screens" },
  { name: "start screens: list all", call: c => c.startScreens.list(true), method: "GET", url: "/api/v1/start-screens?all=true" },
  { name: "start screens: create", call: c => c.startScreens.create({ name: "S", viewId: "v1" }), method: "POST", url: "/api/v1/start-screens", body: { name: "S", viewId: "v1" } },
  { name: "start screens: update", call: c => c.startScreens.update("s1", { name: "T" }), method: "PATCH", url: "/api/v1/start-screens/s1", body: { name: "T" } },
  { name: "start screens: delete", call: c => c.startScreens.delete("s1"), method: "DELETE", url: "/api/v1/start-screens/s1" },
  { name: "start screens: reorder", call: c => c.startScreens.reorder(["b", "a"]), method: "PUT", url: "/api/v1/start-screens/order", body: { ids: ["b", "a"] } },
  { name: "start screens: this user's own", call: c => c.startScreens.setMine({ startScreenId: "" }), method: "PUT", url: "/api/v1/start-screens/me", body: { startScreenId: "" } },
  { name: "preferences: get", call: c => c.prefs.get(), method: "GET", url: "/api/v1/preferences" },
  { name: "preferences: update", call: c => c.prefs.update({ theme: "dark" } as never), method: "PATCH", url: "/api/v1/preferences", body: { theme: "dark" } },
  { name: "app settings: get", call: c => c.appSettings.get(), method: "GET", url: "/api/v1/app-settings" },
  { name: "app settings: update", call: c => c.appSettings.update({ projectDir: null }), method: "PATCH", url: "/api/v1/app-settings", body: { projectDir: null } },
];

const udtRoutes: Route[] = [
  { name: "types: list", call: c => c.udt.types.list(), method: "GET", url: "/api/v1/udt/types", answer: [] },
  { name: "types: get", call: c => c.udt.types.get("t1"), method: "GET", url: "/api/v1/udt/types/t1", answer: { members: [] } },
  { name: "types: delete", call: c => c.udt.types.delete("t1"), method: "DELETE", url: "/api/v1/udt/types/t1" },
  { name: "types: move", call: c => c.udt.types.move("t1", "[P]F"), method: "POST", url: "/api/v1/udt/types/t1/move", body: { newParentPath: "[P]F" }, answer: { members: [] } },
  { name: "types: export", call: c => c.udt.types.export("[P]Motor"), method: "GET", url: "/api/v1/udt/types/export?path=%5BP%5DMotor" },
  {
    name: "types: import",
    call: c => c.udt.types.importTypes("[P]F", { types: [{ path: "[P]Motor", members: [] }] } as never),
    method: "POST",
    url: "/api/v1/udt/types/import",
    body: { targetPath: "[P]F", data: { types: [{ path: "[P]Motor", members: [] }] } },
  },
  { name: "instances: list", call: c => c.udt.instances.list(), method: "GET", url: "/api/v1/udt/instances", answer: [] },
  { name: "instances: get", call: c => c.udt.instances.get("i1"), method: "GET", url: "/api/v1/udt/instances/i1" },
  {
    name: "instances: create",
    call: c => c.udt.instances.create({ typeId: "t1", tagPath: "[P]M1", parameters: { Id: "1" } }),
    method: "POST",
    url: "/api/v1/udt/instances",
    body: { typeId: "t1", tagPath: "[P]M1", parameters: { Id: "1" } },
  },
  { name: "instances: update", call: c => c.udt.instances.update("i1", { parameters: { Id: "2" } }), method: "PATCH", url: "/api/v1/udt/instances/i1", body: { parameters: { Id: "2" } } },
  { name: "instances: sync with its type", call: c => c.udt.instances.sync("i1"), method: "POST", url: "/api/v1/udt/instances/i1/sync" },
  { name: "instances: delete", call: c => c.udt.instances.delete("i1"), method: "DELETE", url: "/api/v1/udt/instances/i1" },
  { name: "type folders: create", call: c => c.udt.folders.create("[P]F"), method: "POST", url: "/api/v1/udt/folders", body: { path: "[P]F" } },
  { name: "type folders: rename, with the path escaped", call: c => c.udt.folders.rename("[P]A.B", "C"), method: "PATCH", url: "/api/v1/udt/folders/%5BP%5DA.B", body: { newName: "C" } },
  { name: "type folders: delete", call: c => c.udt.folders.delete("[P]A.B"), method: "DELETE", url: "/api/v1/udt/folders/%5BP%5DA.B" },
  { name: "type folders: move", call: c => c.udt.folders.move("[P]A", null), method: "POST", url: "/api/v1/udt/folders/move", body: { path: "[P]A", newParentPath: null } },
];

const versionControlRoutes: Route[] = [
  { name: "status", call: c => c.versionControl.status(), method: "GET", url: `${VC}/status` },
  { name: "init", call: c => c.versionControl.init(), method: "POST", url: `${VC}/init` },
  { name: "commit everything", call: c => c.versionControl.commit("Message"), method: "POST", url: `${VC}/commit`, body: { message: "Message" } },
  { name: "commit some files", call: c => c.versionControl.commit("Message", ["a.json"]), method: "POST", url: `${VC}/commit`, body: { message: "Message", paths: ["a.json"] } },
  { name: "discard everything", call: c => c.versionControl.discard(), method: "POST", url: `${VC}/discard`, body: {} },
  { name: "discard some files", call: c => c.versionControl.discard(["a.json"]), method: "POST", url: `${VC}/discard`, body: { paths: ["a.json"] } },
  { name: "changes against the live data", call: c => c.versionControl.changes(), method: "GET", url: `${VC}/changes` },
  { name: "changes between two refs, like a pull request", call: c => c.versionControl.changes({ from: "main", to: "f", mode: "merge-base" }), method: "GET", url: `${VC}/changes?from=main&to=f&mode=merge-base` },
  { name: "diff of one file", call: c => c.versionControl.diff("a/b.json", { from: "x" }), method: "GET", url: `${VC}/diff?path=a%2Fb.json&from=x` },
  { name: "log, from the start", call: c => c.versionControl.log({ limit: 5, skip: 0 }), method: "GET", url: `${VC}/log?limit=5&skip=0` },
  { name: "commit detail, with the hash escaped", call: c => c.versionControl.commitDetail("abc/1"), method: "GET", url: `${VC}/commits/abc%2F1` },
  { name: "branches", call: c => c.versionControl.branches(), method: "GET", url: `${VC}/branches` },
  { name: "create a branch", call: c => c.versionControl.createBranch("f", { from: "main", checkout: true }), method: "POST", url: `${VC}/branches`, body: { name: "f", from: "main", checkout: true } },
  { name: "rename a branch", call: c => c.versionControl.renameBranch("f", "g"), method: "POST", url: `${VC}/branches/rename`, body: { name: "f", newName: "g" } },
  { name: "delete a branch", call: c => c.versionControl.deleteBranch("f"), method: "DELETE", url: `${VC}/branches?name=f` },
  { name: "force-delete a branch", call: c => c.versionControl.deleteBranch("f", true), method: "DELETE", url: `${VC}/branches?name=f&force=true` },
  { name: "check out, keeping changes", call: c => c.versionControl.checkout("main"), method: "POST", url: `${VC}/checkout`, body: { ref: "main", discard: false } },
  { name: "check out, dropping changes", call: c => c.versionControl.checkout("main", true), method: "POST", url: `${VC}/checkout`, body: { ref: "main", discard: true } },
  { name: "merge", call: c => c.versionControl.merge("f", { mode: "squash" as never, allowUnrelated: true }), method: "POST", url: `${VC}/merge`, body: { branch: "f", mode: "squash", allowUnrelated: true } },
  { name: "revert", call: c => c.versionControl.revert("abc"), method: "POST", url: `${VC}/revert`, body: { sha: "abc" } },
  { name: "cherry-pick", call: c => c.versionControl.cherryPick("abc"), method: "POST", url: `${VC}/cherry-pick`, body: { sha: "abc" } },
  { name: "abort what waits on conflicts", call: c => c.versionControl.abortOperation(), method: "POST", url: `${VC}/operation/abort` },
  { name: "continue it", call: c => c.versionControl.continueOperation("Done"), method: "POST", url: `${VC}/operation/continue`, body: { message: "Done" } },
  { name: "read a conflict", call: c => c.versionControl.conflict("a.json"), method: "GET", url: `${VC}/conflict?path=a.json` },
  { name: "resolve a conflict", call: c => c.versionControl.resolveConflict("a.json", "ours" as never, "text"), method: "POST", url: `${VC}/conflict/resolve`, body: { path: "a.json", resolution: "ours", content: "text" } },
  { name: "read the remote", call: c => c.versionControl.remote(), method: "GET", url: `${VC}/remote` },
  { name: "set the remote", call: c => c.versionControl.setRemote({ url: "git@x:y.git" } as never), method: "PUT", url: `${VC}/remote`, body: { url: "git@x:y.git" } },
  { name: "remove the remote", call: c => c.versionControl.removeRemote(), method: "DELETE", url: `${VC}/remote` },
  { name: "fetch", call: c => c.versionControl.fetch(), method: "POST", url: `${VC}/fetch` },
  { name: "pull", call: c => c.versionControl.pull(), method: "POST", url: `${VC}/pull`, body: {} },
  { name: "push with force", call: c => c.versionControl.push({ force: true }), method: "POST", url: `${VC}/push`, body: { force: true } },
];

describe("the routes the client calls", () => {
  let calls: { url: string; init: RequestInit }[];
  const client = new Client("http://gateway");

  beforeEach(() => {
    calls = [];
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  const answering = (answer: unknown) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
    }));
  };

  describe.each([
    ["tags", tagRoutes],
    ["alarms", alarmRoutes],
    ["modules and their servers", moduleRoutes],
    ["drivers and connections", driverRoutes],
    ["administration", adminRoutes],
    ["screens, dashboards and settings", screenRoutes],
    ["types and instances", udtRoutes],
    ["version control", versionControlRoutes],
  ])("%s", (_group, routes) => {
    it.each(routes)("$name", async ({ call, method, url, body, answer }) => {
      answering(answer ?? {});

      await call(client);

      expect(calls).toHaveLength(1);
      expect(`${calls[0]!.init.method ?? "GET"} ${calls[0]!.url}`).toBe(`${method} http://gateway${url}`);
      if (body === undefined) expect(calls[0]!.init.body).toBeUndefined();
      else expect(JSON.parse(String(calls[0]!.init.body))).toEqual(body);
    });
  });
});

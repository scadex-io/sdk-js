import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./rest.js";
import type { NamedQueryInput } from "../types/index.js";
import type { NamedQueryTestRequest } from "../types/queries.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("named queries and call home client", () => {
  let calls: Call[];
  const client = new Client("http://gateway/");
  const input: NamedQueryInput = {
    name: "tank-level", description: "", connectionId: "db1", kind: "query", sql: "SELECT level FROM tanks WHERE tank = @tank",
    parameters: [{ name: "tank", type: "text", required: true, maxLength: 40, defaultValue: null }], access: "operator", enabled: true, maxRows: 500,
  };

  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return init.method === "DELETE" ? new Response(null, { status: 204 }) : json({});
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("lists, reads, creates, changes and deletes queries at /api/v1/queries", async () => {
    await client.queries.list();
    await client.queries.get("a b");
    await client.queries.create(input);
    await client.queries.update("q1", input);
    await client.queries.delete("q1");

    expect(calls.map(call => `${call.init.method ?? "GET"} ${call.url}`)).toEqual([
      "GET http://gateway/api/v1/queries",
      "GET http://gateway/api/v1/queries/a%20b",
      "POST http://gateway/api/v1/queries",
      "PUT http://gateway/api/v1/queries/q1",
      "DELETE http://gateway/api/v1/queries/q1",
    ]);
    expect(JSON.parse(String(calls[2]!.init.body))).toEqual(input);
    expect(JSON.parse(String(calls[3]!.init.body))).toEqual(input);
  });

  it("tries a draft at /api/v1/queries/test, with the values to run it with", async () => {
    const request: NamedQueryTestRequest = { connectionId: "db1", kind: "update", sql: "DELETE FROM t WHERE a = @a", parameters: [], params: { a: 1 } };
    await client.queries.test(request);
    expect(calls[0]!.url).toBe("http://gateway/api/v1/queries/test");
    expect(calls[0]!.init.method).toBe("POST");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(request);
  });

  it("runs a query by name, with its parameters under params", async () => {
    await client.queries.run("tank-level", { tank: "north" });
    await client.queries.run("tank-level");
    expect(calls[0]!.url).toBe("http://gateway/api/v1/queries/tank-level/run");
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ params: { tank: "north" } });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ params: {} });
  });

  it("reads the call home status and checks in now, as administrator calls", async () => {
    await client.callHome.get();
    await client.callHome.send();
    expect(calls.map(call => `${call.init.method ?? "GET"} ${call.url}`)).toEqual([
      "GET http://gateway/api/v1/admin/call-home",
      "POST http://gateway/api/v1/admin/call-home/send",
    ]);
  });
});

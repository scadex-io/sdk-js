import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, ScadexApiError } from "./rest.js";
import { ScadexClient } from "./scadex-client.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("what modules put in the dashboard and keep in the gateway", () => {
  let calls: Call[];
  let reply: (call: Call) => Response;
  const client = new Client("http://gateway/");
  const headersOf = (call: Call) => call.init.headers as Record<string, string>;

  beforeEach(() => {
    calls = [];
    reply = () => json({});
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      const call = { url, init };
      calls.push(call);
      return reply(call);
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  describe("moduleUi", () => {
    it("lists the pages of the running modules", async () => {
      reply = () => json({ modules: [{ id: "io.acme.crm", sections: [] }] });

      expect(await client.moduleUi.list()).toEqual({ modules: [{ id: "io.acme.crm", sections: [] }] });
      expect(calls[0]!.url).toBe("http://gateway/api/v1/runtime/ui");
    });
  });

  describe("moduleUsage", () => {
    const snapshot = {
      intervalSeconds: 10, processors: 8, cpuMeasured: true,
      gateway: { cpuPercent: 4.2, memoryMb: 310, managedHeapMb: 120, allocatedPerSecond: 2_000_000 },
      modules: [{
        id: "io.acme.crm", startedAt: "2026-11-17T10:00:00Z", running: true, now: null, recent: [],
        totals: { cpuSeconds: 1.5, allocatedBytes: 1000, tagPublishes: 1, tagReads: 2, tagWrites: 3, valuesDelivered: 4, events: 5, requests: 6, requestFailures: 0, requestMillis: 60, documentReads: 7, documentWrites: 8, assetReads: 9, assetWrites: 10 },
      }],
    };

    it("reads what each module costs the gateway, as the gateway says it", async () => {
      reply = () => json(snapshot);

      expect(await client.moduleUsage()).toEqual(snapshot);
      expect(calls[0]!.url).toBe("http://gateway/api/v1/runtime/modules/usage");
      expect(calls[0]!.init.method ?? "GET").toBe("GET");
      expect(calls[0]!.init.body).toBeUndefined();
    });

    it("keeps the body of a refusal, as the other calls do", async () => {
      reply = () => json({ message: "Sign in." }, 401);

      const failure = await client.moduleUsage().catch(error => error);

      expect(failure).toBeInstanceOf(ScadexApiError);
      expect(failure.status).toBe(401);
    });
  });

  describe("moduleApi", () => {
    const api = client.moduleApi("io.acme.crm");

    it("calls the module's own routes with the verb and the JSON body", async () => {
      reply = () => json({ ok: true });

      await api.get("/accounts");
      await api.post("accounts", { name: "Ada" });
      await api.put("/accounts/1", { name: "Ada L" });
      await api.patch("/accounts/1", { note: null });
      await api.delete("/accounts/1");

      expect(calls.map(call => [call.init.method, call.url])).toEqual([
        ["GET", "http://gateway/api/v1/modules/io.acme.crm/accounts"],
        ["POST", "http://gateway/api/v1/modules/io.acme.crm/accounts"],
        ["PUT", "http://gateway/api/v1/modules/io.acme.crm/accounts/1"],
        ["PATCH", "http://gateway/api/v1/modules/io.acme.crm/accounts/1"],
        ["DELETE", "http://gateway/api/v1/modules/io.acme.crm/accounts/1"],
      ]);
      expect(calls[1]!.init.body).toBe('{"name":"Ada"}');
      expect(calls[0]!.init.body).toBeUndefined();
    });

    it("sends an empty object for a post with nothing to say, so the route still sees JSON", async () => {
      await api.post("/sync");

      expect(calls[0]!.init.body).toBe("{}");
    });

    it("keeps the body of the module's error so its envelope can be read", async () => {
      reply = () => json({ error: { code: "validation_error", message: "Some fields need attention.", fields: [{ field: "email", message: "Not an address." }] } }, 400);

      const failure = await api.post("/accounts", {}).catch(error => error);

      expect(failure).toBeInstanceOf(ScadexApiError);
      expect(failure.status).toBe(400);
      expect(failure.message).toBe("HTTP 400: Some fields need attention.");
      expect(failure.body.error.fields[0].field).toBe("email");
    });

    it("gives the address of a route, and escapes the module id", () => {
      expect(api.url("/export.csv")).toBe("http://gateway/api/v1/modules/io.acme.crm/export.csv");
      expect(client.moduleApi("odd id").url("x")).toBe("http://gateway/api/v1/modules/odd%20id/x");
    });
  });

  describe("moduleDocuments", () => {
    const docs = client.moduleDocuments("io.acme.crm");
    const base = "http://gateway/api/v1/runtime/modules/io.acme.crm/data";

    it("lists the collections", async () => {
      reply = () => json({ collections: [{ name: "a", documents: 2, bytes: 10, updatedAt: null }], documents: 2, bytes: 10 });

      expect((await docs.collections()).documents).toBe(2);
      expect(calls[0]!.url).toBe(base);
    });

    it("queries with a body, so any value can be said", async () => {
      reply = () => json({ items: [], total: 0, skip: 0, limit: 50 });

      await docs.query("people", { where: [{ field: "age", op: "gt", value: 40 }], orderBy: "age", desc: true, limit: 10 });

      expect(calls[0]!.url).toBe(`${base}/people/query`);
      expect(calls[0]!.init.method).toBe("POST");
      expect(JSON.parse(calls[0]!.init.body as string)).toEqual({ where: [{ field: "age", op: "gt", value: 40 }], orderBy: "age", desc: true, limit: 10 });
    });

    it("reads a document, and a missing one as null", async () => {
      reply = () => json({ message: "There is no document 'people/x'." }, 404);

      expect(await docs.get("people", "x")).toBeNull();
      expect(calls[0]!.url).toBe(`${base}/people/x`);
    });

    it("does not hide a failure that is not a missing document", async () => {
      reply = () => json({ message: "This module's storage needs the admin role to read." }, 403);

      await expect(docs.get("people", "x")).rejects.toBeInstanceOf(ScadexApiError);
    });

    it("escapes the names it is given", async () => {
      await docs.get("people", "a/b c");

      expect(calls[0]!.url).toBe(`${base}/people/a%2Fb%20c`);
    });

    it("creates under an id of the gateway's making and writes a whole document", async () => {
      await docs.create("tickets", { title: "Printer" });
      await docs.put("tickets", "t1", { title: "Printer" });

      expect(calls.map(call => [call.init.method, call.url])).toEqual([["POST", `${base}/tickets`], ["PUT", `${base}/tickets/t1`]]);
      expect(calls[0]!.init.body).toBe('{"title":"Printer"}');
    });

    it("says the version a write is based on as If-Match, zero included", async () => {
      await docs.put("tickets", "t1", {}, { ifVersion: 0 });
      await docs.patch("tickets", "t1", { status: "closed" }, { ifVersion: 3 });
      await docs.delete("tickets", "t1", { ifVersion: 4 });
      await docs.put("tickets", "t1", {});

      expect(headersOf(calls[0]!)["If-Match"]).toBe("0");
      expect(headersOf(calls[1]!)["If-Match"]).toBe("3");
      expect(headersOf(calls[2]!)["If-Match"]).toBe("4");
      expect(headersOf(calls[3]!)["If-Match"]).toBeUndefined();
      expect(calls[1]!.init.method).toBe("PATCH");
    });

    it("keeps the current version a conflict names", async () => {
      reply = () => json({ statusCode: 409, message: "Document is at version 2.", currentVersion: 2 }, 409);

      const failure = await docs.put("tickets", "t1", {}, { ifVersion: 1 }).catch(error => error);

      expect(failure.status).toBe(409);
      expect(failure.body.currentVersion).toBe(2);
    });

    it("drops a collection and says how many documents went", async () => {
      reply = () => json({ collection: "tickets", removed: 7 });

      expect(await docs.drop("tickets")).toBe(7);
      expect(calls[0]!.init.method).toBe("DELETE");
      expect(calls[0]!.url).toBe(`${base}/tickets`);
    });
  });

  describe("moduleAssets", () => {
    const assets = client.moduleAssets("io.acme.crm");
    const base = "http://gateway/api/v1/runtime/modules/io.acme.crm/assets";

    it("lists, with a prefix when given", async () => {
      reply = () => json({ assets: [], count: 0, bytes: 0, maxAssetBytes: 1, maxBytes: 2 });

      await assets.list();
      await assets.list("logos/");

      expect(calls.map(call => call.url)).toEqual([base, `${base}?prefix=logos%2F`]);
    });

    it("puts a file under its path with its type and its notes", async () => {
      await assets.put("logos/acme.png", new Blob([new Uint8Array([1, 2])], { type: "image/png" }), { metadata: { for: "acme" } });

      expect(calls[0]!.url).toBe(`${base}/logos/acme.png`);
      expect(calls[0]!.init.method).toBe("PUT");
      expect(headersOf(calls[0]!)["Content-Type"]).toBe("image/png");
      expect(headersOf(calls[0]!)["X-Asset-Metadata"]).toBe('{"for":"acme"}');
    });

    it("types text as text and anything unsaid as bytes, and an explicit type wins", async () => {
      await assets.put("a.txt", "hello");
      await assets.put("b.bin", new Uint8Array([1]));
      await assets.put("c.csv", "a,b", { contentType: "text/csv" });

      expect(calls.map(call => headersOf(call)["Content-Type"])).toEqual(["text/plain; charset=utf-8", "application/octet-stream", "text/csv"]);
      expect(headersOf(calls[0]!)["X-Asset-Metadata"]).toBeUndefined();
    });

    it("escapes each segment of a path and leaves the slashes", async () => {
      await assets.put("my docs/a b.txt", "x");

      expect(calls[0]!.url).toBe(`${base}/my%20docs/a%20b.txt`);
    });

    it("uploads a chosen file as a form, under its name or the path given", async () => {
      const file = new File(["x"], "notes.txt", { type: "text/plain" });

      await assets.upload(file);
      await assets.upload(file, { path: "deep/notes.txt", metadata: { kind: "upload" } });

      const [named, placed] = calls.map(call => call.init.body as FormData);
      expect(calls[0]!.url).toBe(base);
      expect((named!.get("file") as File).name).toBe("notes.txt");
      expect(named!.get("path")).toBeNull();
      expect(placed!.get("path")).toBe("deep/notes.txt");
      expect(placed!.get("metadata")).toBe('{"kind":"upload"}');
      expect(headersOf(calls[0]!)["Content-Type"]).toBeUndefined();
    });

    it("deletes", async () => {
      await assets.delete("a/b.txt");

      expect(calls[0]!.init.method).toBe("DELETE");
      expect(calls[0]!.url).toBe(`${base}/a/b.txt`);
    });

    it("gives the address of an asset, as a download when asked", () => {
      expect(assets.url("logos/acme.png")).toBe(`${base}/logos/acme.png`);
      expect(assets.url("logos/acme.png", { download: true })).toBe(`${base}/logos/acme.png?download=true`);
    });

    it("reads the content as a blob, and a missing asset as null", async () => {
      reply = () => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "image/png" } });
      const blob = await assets.read("a.png");
      reply = () => json({ message: "There is no asset." }, 404);

      expect(blob!.size).toBe(3);
      expect(await assets.read("nope.png")).toBeNull();
    });

    it("does not hide a failure that is not a missing asset", async () => {
      reply = () => json({ message: "No." }, 403);

      const failure = await assets.read("a.png").catch(error => error);

      expect(failure).toBeInstanceOf(ScadexApiError);
      expect(failure.message).toBe("HTTP 403: No.");
    });
  });

  it("is on the client the dashboard uses", () => {
    const scadex = new ScadexClient("http://gateway/");

    expect(typeof scadex.moduleApi("io.acme.crm").get).toBe("function");
    expect(typeof scadex.moduleDocuments("io.acme.crm").query).toBe("function");
    expect(typeof scadex.moduleAssets("io.acme.crm").list).toBe("function");
    expect(typeof scadex.moduleUi.list).toBe("function");
    expect(typeof scadex.moduleUsage).toBe("function");
  });
});

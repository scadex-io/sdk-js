import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, MODULE_IDS, ScadexApiError } from "./rest.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200, statusText = "") =>
  new Response(JSON.stringify(body), { status, statusText, headers: { "content-type": "application/json" } });

const BASE = "http://gateway/api/v1/modules/io.scadex.licensing";

describe("licensing service client", () => {
  let calls: Call[];
  let reply: (call: Call) => Response;
  const client = new Client("http://gateway/");
  const sent = (index: number) => JSON.parse(String(calls[index]!.init.body));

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

  it("names the module the routes live under", () => {
    expect(MODULE_IDS.licensing).toBe("io.scadex.licensing");
  });

  it("reads whether the service can sign, and lists licences with the limit only when one is given", async () => {
    reply = call => json(call.url.endsWith("/health") ? { status: "ok", issuing: false } : { licences: [{ licenceId: "l1" }] });

    expect(await client.licensingService.health()).toEqual({ status: "ok", issuing: false });
    expect(await client.licensingService.licences.list()).toEqual([{ licenceId: "l1" }]);
    await client.licensingService.licences.list(50);

    expect(calls.map(call => `${call.init.method ?? "GET"} ${call.url}`)).toEqual([
      `GET ${BASE}/health`,
      `GET ${BASE}/staff/licences`,
      `GET ${BASE}/staff/licences?limit=50`,
    ]);
  });

  it("filters the licences by state, batch and a search, and still takes a limit alone", async () => {
    reply = () => json({ licences: [] });

    await client.licensingService.licences.list({ state: "unbound", batch: "launch", q: "Plant" });
    await client.licensingService.licences.list({ limit: 5 });

    expect(calls.map(call => call.url)).toEqual([
      `${BASE}/staff/licences?state=unbound&batch=launch&q=Plant`,
      `${BASE}/staff/licences?limit=5`,
    ]);
  });

  it("makes licences nobody has claimed yet, and answers with their codes once", async () => {
    reply = () => json({ batch: "launch", count: 2, licences: [{ licenceId: "l1", code: "SCDX-AAAAA-BBBBB-CCCCC-DDDDD" }, { licenceId: "l2", code: "SCDX-EEEEE-FFFFF-GGGGG-HHHHH" }] });

    const made = await client.licensingService.licences.create({ count: 2, batch: "launch", entitlements: [{ id: "*" }], supportMonths: 12 });

    expect(made.licences.map(licence => licence.licenceId)).toEqual(["l1", "l2"]);
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.url).toBe(`${BASE}/staff/licences`);
    expect(sent(0)).toEqual({ count: 2, batch: "launch", entitlements: [{ id: "*" }], supportMonths: 12 });
  });

  it("edits a licence with only what is changed, the version being edited included", async () => {
    reply = () => json({ licenceId: "l 1", serial: 4, file: "{signed}", changed: true });

    const edited = await client.licensingService.licences.edit("l 1", { customer: "Plant AB", entitlements: [{ id: "io.scadex.driver.*" }], supportUntil: null, serial: 3 });

    expect(edited).toEqual({ licenceId: "l 1", serial: 4, file: "{signed}", changed: true });
    expect(calls[0]!.init.method).toBe("PUT");
    expect(calls[0]!.url).toBe(`${BASE}/staff/licences/l%201`);
    expect(sent(0)).toEqual({ customer: "Plant AB", entitlements: [{ id: "io.scadex.driver.*" }], supportUntil: null, serial: 3 });
  });

  it("keeps the body of a refused edit, so a stale version can be told from another refusal", async () => {
    reply = () => json({ error: { code: "stale", message: "Someone changed this licence." } }, 409);

    const failure = await client.licensingService.licences.edit("l1", { note: "x", serial: 1 }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ScadexApiError);
    expect((failure as ScadexApiError).status).toBe(409);
    expect((failure as ScadexApiError).message).toContain("Someone changed this licence.");
  });

  it("asks for a new activation code for one licence", async () => {
    reply = () => json({ code: "SCDX-AAAAA-BBBBB-CCCCC-DDDDD" });

    expect(await client.licensingService.licences.newCode("l1")).toEqual({ code: "SCDX-AAAAA-BBBBB-CCCCC-DDDDD" });
    expect(calls[0]!.init.method).toBe("POST");
    expect(calls[0]!.url).toBe(`${BASE}/staff/licences/l1/code`);
  });

  it("issues a licence with the body it was given, and answers with the signed file", async () => {
    reply = () => json({ licenceId: "l1", serial: 1, file: "{signed}" });
    const licence = { customer: "Plant", instanceId: "0b8a2f64-5c0e-4e0e-9a43-6f2d0f0c6b11", kind: "commercial" as const, entitlements: [{ id: "core" }] };

    expect(await client.licensingService.licences.issue(licence)).toEqual({ licenceId: "l1", serial: 1, file: "{signed}" });

    expect(calls[0]!.url).toBe(`${BASE}/staff/licences`);
    expect(calls[0]!.init.method).toBe("POST");
    expect(sent(0)).toEqual(licence);
  });

  it("lists vouchers of a batch or of all, and makes a batch, which answers the codes", async () => {
    reply = call => (call.init.method === "POST" ? json({ batch: "b1", count: 2, codes: ["A", "B"] }) : json({ vouchers: [{ batch: "b1" }] }));

    expect(await client.licensingService.vouchers.list({ batch: "b 1", limit: 10 })).toEqual([{ batch: "b1" }]);
    await client.licensingService.vouchers.list();
    const minted = await client.licensingService.vouchers.mint({ batch: "b1", count: 2, entitlements: [{ id: "core" }], supportMonths: 12 });

    expect(minted.codes).toEqual(["A", "B"]);
    expect(calls[0]!.url).toBe(`${BASE}/staff/vouchers?batch=b+1&limit=10`);
    expect(calls[1]!.url).toBe(`${BASE}/staff/vouchers`);
    expect(calls[2]!.init.method).toBe("POST");
    expect(sent(2)).toEqual({ batch: "b1", count: 2, entitlements: [{ id: "core" }], supportMonths: 12 });
  });

  it("registers a vendor, suspends it, and makes, lists and revokes its keys, with the ids made safe for an address", async () => {
    reply = call => {
      if (call.url.endsWith("/keys") && call.init.method === "POST") return json({ key: "scxv_1_secret", note: "This is the only time the key is shown." });
      if (call.url.endsWith("/keys")) return json({ keys: [{ keyId: "k1" }] });
      if (call.url.endsWith("/staff/vendors") && !call.init.method) return json({ vendors: [{ id: "acme" }] });
      return json({ ok: true });
    };

    expect(await client.licensingService.vendors.list()).toEqual([{ id: "acme" }]);
    await client.licensingService.vendors.create({ id: "acme", name: "Acme", prefixes: ["com.acme."] });
    await client.licensingService.vendors.setStatus("a/b", "suspended");
    expect(await client.licensingService.vendors.keys.list("acme")).toEqual([{ keyId: "k1" }]);
    expect((await client.licensingService.vendors.keys.mint("acme", { label: "ci" })).key).toBe("scxv_1_secret");
    await client.licensingService.vendors.keys.mint("acme");
    await client.licensingService.vendors.keys.revoke("acme", "k 1");

    expect(calls.map(call => `${call.init.method ?? "GET"} ${call.url.replace(BASE, "")}`)).toEqual([
      "GET /staff/vendors",
      "POST /staff/vendors",
      "POST /staff/vendors/a%2Fb/status",
      "GET /staff/vendors/acme/keys",
      "POST /staff/vendors/acme/keys",
      "POST /staff/vendors/acme/keys",
      "DELETE /staff/vendors/acme/keys/k%201",
    ]);
    expect(sent(1)).toEqual({ id: "acme", name: "Acme", prefixes: ["com.acme."] });
    expect(sent(2)).toEqual({ status: "suspended" });
    expect(sent(4)).toEqual({ label: "ci" });
    expect(sent(5)).toEqual({});
  });

  it("reads the revocation list that is up (or none), and puts up a newer one as text", async () => {
    reply = call => (call.init.method === "PUT"
      ? json({ issuedAt: "2026-11-15T00:00:00Z", keys: ["k"], subjects: [] })
      : json({ list: calls.length === 1 ? null : { issuedAt: "2026-11-14T00:00:00Z", keys: [], subjects: ["v"] } }));

    expect(await client.licensingService.revocations.get()).toBeNull();
    expect(await client.licensingService.revocations.get()).toEqual({ issuedAt: "2026-11-14T00:00:00Z", keys: [], subjects: ["v"] });
    const put = await client.licensingService.revocations.put("{\"payload\":\"x\",\"signature\":\"y\"}");

    expect(put.keys).toEqual(["k"]);
    expect(calls[2]!.init.method).toBe("PUT");
    expect(calls[2]!.url).toBe(`${BASE}/staff/revocations`);
    expect(sent(2)).toEqual({ list: "{\"payload\":\"x\",\"signature\":\"y\"}" });
  });

  it("reads the ledger, newest first, by actor when one is given", async () => {
    reply = () => json({ ledger: [{ id: 2 }, { id: 1 }] });

    expect(await client.licensingService.ledger.list({ limit: 25, actor: "staff" })).toEqual([{ id: 2 }, { id: 1 }]);
    await client.licensingService.ledger.list();

    expect(calls[0]!.url).toBe(`${BASE}/staff/ledger?limit=25&actor=staff`);
    expect(calls[1]!.url).toBe(`${BASE}/staff/ledger`);
  });

  it("says why in the sentence of the service's error envelope, and keeps its code and fields for the caller", async () => {
    const error = { code: "validation_error", message: "Some fields need attention.", fields: [{ field: "prefixes", message: "Not a namespace." }] };
    reply = () => json({ error }, 400, "Bad Request");

    const failed = (await client.licensingService.vendors.create({ id: "x", name: "X", prefixes: [] }).catch((e: unknown) => e)) as ScadexApiError;

    expect(failed).toBeInstanceOf(ScadexApiError);
    expect(failed.status).toBe(400);
    expect(failed.message).toBe("HTTP 400: Some fields need attention.");
    expect(failed.body).toEqual({ error });
  });

  it("tells an older list from a bad one by the status and the code", async () => {
    reply = () => json({ error: { code: "older_list", message: "The list up now is from 2026-11-14 10:00." } }, 409, "Conflict");

    const failed = (await client.licensingService.revocations.put("x").catch((e: unknown) => e)) as ScadexApiError;

    expect(failed.status).toBe(409);
    expect((failed.body as { error: { code: string } }).error.code).toBe("older_list");
  });
});

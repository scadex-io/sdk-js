import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./rest.js";

type Call = { url: string; init: RequestInit };

describe("licensing client", () => {
  let calls: Call[];
  const client = new Client("http://gateway/");

  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("reads the licence, imports a file and asks for an activation request", async () => {
    await client.licensing.get();
    await client.licensing.import("-----BEGIN SCADEX LICENSE-----\nabc\n-----END SCADEX LICENSE-----");
    await client.licensing.activationRequest();
    await client.licensing.redeem("SCDX-AAAAA-BBBBB-CCCCC-DDDDD", "a customer");
    await client.licensing.fetch();

    expect(calls.map(call => `${call.init.method ?? "GET"} ${call.url}`)).toEqual([
      "GET http://gateway/api/v1/licensing",
      "POST http://gateway/api/v1/licensing/import",
      "GET http://gateway/api/v1/licensing/activation-request",
      "POST http://gateway/api/v1/licensing/redeem",
      "POST http://gateway/api/v1/licensing/fetch",
    ]);
    expect(JSON.parse(String(calls[3]!.init.body))).toEqual({ code: "SCDX-AAAAA-BBBBB-CCCCC-DDDDD", customer: "a customer" });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({ license: "-----BEGIN SCADEX LICENSE-----\nabc\n-----END SCADEX LICENSE-----" });
  });

  it("hands on what the roots have withdrawn: the counts in the status, and how many a fetch newly withdrew", async () => {
    const revocations = { issuedAt: "2026-11-15T10:00:00Z", keys: 2, subjects: 1 };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(
      JSON.stringify(url.endsWith("/fetch")
        ? { reached: true, found: 0, taken: 0, revoked: 3, error: null, licensing: { revocations } }
        : { revocations }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));

    expect((await client.licensing.get()).revocations).toEqual(revocations);
    const fetched = await client.licensing.fetch();
    expect(fetched.revoked).toBe(3);
    expect(fetched.licensing.revocations).toEqual(revocations);
  });

  it("reads a gateway that knows of no list (null) and one older than the field (absent)", async () => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(
      JSON.stringify(url.endsWith("/fetch") ? { reached: true, found: 0, taken: 0, error: null, licensing: {} } : { revocations: null }),
      { status: 200, headers: { "content-type": "application/json" } },
    )));

    expect((await client.licensing.get()).revocations).toBeNull();
    const fetched = await client.licensing.fetch();
    expect(fetched.revoked).toBeUndefined();
    expect(fetched.licensing.revocations).toBeUndefined();
  });
});

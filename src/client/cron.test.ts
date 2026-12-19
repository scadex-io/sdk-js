import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "./rest.js";
import type { CronJobInput } from "../types/index.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("script engine client", () => {
  let calls: Call[];
  const client = new Client("http://gateway/");
  const job: CronJobInput = {
    name: "Level watch",
    enabled: true,
    trigger: { kind: "tag-change", paths: ["[default]Plant.Tank1.Level"], on: ["value"], initial: false },
    action: { kind: "script", script: "return 1;" },
  };

  beforeEach(() => {
    calls = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return json({});
    }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tries a job as it is when no sample is given", async () => {
    await client.cron.test(job);

    expect(calls[0].url).toBe("http://gateway/api/v1/modules/io.scadex.cron/test");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual(job);
  });

  it("sends a sample event beside the job, even one that is falsy", async () => {
    await client.cron.test(job, { tagPath: "x" });
    await client.cron.test(job, 0);

    expect(JSON.parse(String(calls[0].init.body))).toEqual({ ...job, sample: { tagPath: "x" } });
    expect(JSON.parse(String(calls[1].init.body))).toEqual({ ...job, sample: 0 });
  });

  it("sends a message by name, with its payload as the body", async () => {
    await client.cron.messages.send("reset counters", { line: 2 });
    await client.cron.messages.send("ping");

    expect(calls[0].url).toBe("http://gateway/api/v1/modules/io.scadex.cron/messages/reset%20counters");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ line: 2 });
    expect(String(calls[1].init.body)).toBe("null");
  });
});

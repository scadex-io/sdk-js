import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, ScadexApiError } from "./rest.js";

type Call = { url: string; init: RequestInit };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("modules client", () => {
  let calls: Call[];
  let reply: (call: Call) => Response;
  const client = new Client("http://gateway/");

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

  it("lists and reads modules, and reads a missing one as null", async () => {
    reply = call => call.url.endsWith("/modules") ? json([{ id: "a" }]) : json({ message: "There is no module 'nope'." }, 404);

    expect(await client.modules.list()).toEqual([{ id: "a" }]);
    expect(await client.modules.get("nope")).toBeNull();
    expect(calls[1].url).toBe("http://gateway/api/v1/runtime/modules/nope");
  });

  it("does not hide a failure that is not a missing module", async () => {
    reply = () => json({ message: "Nope." }, 403);

    await expect(client.modules.get("a")).rejects.toBeInstanceOf(ScadexApiError);
  });

  it.each(["start", "stop", "restart"] as const)("%s posts to the module", async action => {
    await client.modules.start("io.scadex.cron");
    await client.modules[action]("io.scadex.cron");

    const last = calls[calls.length - 1];
    expect(last.url).toBe(`http://gateway/api/v1/runtime/modules/io.scadex.cron/${action}`);
    expect(last.init.method).toBe("POST");
  });

  it("escapes a module id in the path", async () => {
    await client.modules.stop("weird id/../x");

    expect(calls[0].url).toBe("http://gateway/api/v1/runtime/modules/weird%20id%2F..%2Fx/stop");
  });

  it("uploads a package as a form without a JSON content type", async () => {
    const file = new File([new Uint8Array([1, 2, 3])], "probe.zip", { type: "application/zip" });

    await client.modules.install(file, { replace: true });

    const { url, init } = calls[0];
    expect(url).toBe("http://gateway/api/v1/runtime/modules?replace=true");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("file")).toBeInstanceOf(File);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
  });

  it("installs without starting when asked, and defaults to a plain install", async () => {
    const file = new Blob([new Uint8Array([1])]);

    await client.modules.install(file, { start: false });
    await client.modules.install(file);

    expect(calls[0].url).toBe("http://gateway/api/v1/runtime/modules?start=false");
    expect(calls[1].url).toBe("http://gateway/api/v1/runtime/modules");
  });

  it("shows why an install was refused", async () => {
    reply = () => json({ message: "Module 'a' 1.0.0 is already installed. Upload with replace=true to install 1.1.0 over it." }, 409);

    const error = await client.modules.install(new Blob(["x"])).catch(e => e as ScadexApiError);

    expect(error.status).toBe(409);
    expect(error.message).toContain("replace=true");
  });

  it("removes with or without the module's data", async () => {
    await client.modules.remove("a");
    await client.modules.remove("a", { purgeData: true });

    expect(calls.map(c => `${c.init.method} ${c.url}`)).toEqual([
      "DELETE http://gateway/api/v1/runtime/modules/a",
      "DELETE http://gateway/api/v1/runtime/modules/a?purgeData=true",
    ]);
  });

  it("sets the log level with a JSON body", async () => {
    await client.modules.setLogLevel("a", "debug");

    expect(calls[0].url).toBe("http://gateway/api/v1/runtime/modules/a/log-level");
    expect(calls[0].init.method).toBe("PUT");
    expect(JSON.parse(calls[0].init.body as string)).toEqual({ level: "debug" });
  });

  it("reads logs with only the filters that are set", async () => {
    reply = () => json({ entries: [], nextBefore: null, level: "Information" });

    await client.modules.logs("a", { level: "warning", search: "boom x", before: 40, limit: 50, instance: "" });

    expect(calls[0].url).toBe("http://gateway/api/v1/runtime/modules/a/logs?level=warning&search=boom+x&before=40&limit=50");
    expect(client.modules.logDownloadUrl("a b")).toBe("http://gateway/api/v1/runtime/modules/a%20b/logs/download");
  });

  describe("followLogs", () => {
    const entry = (id: number, message: string) => ({ id, at: "2026-11-03T20:00:00Z", level: "Information", instance: null, message, exception: null, source: "module" });
    const event = (e: unknown) => `id: ${(e as { id: number }).id}\nevent: log\ndata: ${JSON.stringify(e)}\n\n`;

    const stream = (chunks: string[]) =>
      new Response(new ReadableStream({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
          controller.close();
        },
      }), { status: 200, headers: { "content-type": "text/event-stream" } });

    it("hands each log event on, even when events are split across chunks, and ignores comments", async () => {
      const first = event(entry(1, "one"));
      const second = event(entry(2, "two"));
      reply = () => stream([": connected\n\n", first.slice(0, 20), first.slice(20) + second.slice(0, 5), second.slice(5), ": keepalive\n\n"]);
      const seen: string[] = [];

      await client.modules.followLogs("a", { level: "warning", after: 7 }, e => seen.push(e.message));

      expect(seen).toEqual(["one", "two"]);
      expect(calls[0].url).toBe("http://gateway/api/v1/runtime/modules/a/logs/stream?level=warning&after=7");
      expect((calls[0].init.headers as Record<string, string>).Accept).toBe("text/event-stream");
    });

    it("explains a refusal", async () => {
      reply = () => json({ message: "Forbidden." }, 403);

      await expect(client.modules.followLogs("a", {}, () => {})).rejects.toMatchObject({ status: 403 });
    });

    it("ends quietly when aborted", async () => {
      const controller = new AbortController();
      reply = () => new Response(new ReadableStream({
        start(c) { controller.signal.addEventListener("abort", () => c.error(new DOMException("aborted", "AbortError"))); },
      }), { status: 200 });

      const done = client.modules.followLogs("a", { signal: controller.signal }, () => {});
      controller.abort();

      await expect(done).resolves.toBeUndefined();
    });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, ScadexApiError } from "./rest.js";

type Init = RequestInit & { headers: Record<string, string>; signal: AbortSignal };
type Call = { url: string; init: Init };

const json = (body: unknown, status = 200, statusText = "") =>
  new Response(JSON.stringify(body), { status, statusText, headers: { "content-type": "application/json" } });

/** Puts a token where the browser keeps one, without a DOM: all the client needs of `window` is its storage. */
function signedInWith(token: string) {
  vi.stubGlobal("window", {
    localStorage: { getItem: (key: string) => (key === "better-auth.session_token" ? token : null) },
    sessionStorage: { getItem: () => null },
  });
}

describe("how the client makes a request", () => {
  let calls: Call[];
  let reply: (call: Call) => Response | Promise<Response>;
  const client = new Client("http://gateway");

  beforeEach(() => {
    calls = [];
    reply = () => json({ ok: true });
    vi.stubGlobal("fetch", vi.fn(async (url: string, init: Init) => {
      const call = { url, init };
      calls.push(call);
      return reply(call);
    }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  describe("the address and the headers", () => {
    it("sends a read as a bare GET: no body, no content type and no credentials when nobody is signed in", async () => {
      await client.users.list();

      expect(calls).toHaveLength(1);
      expect(calls[0]!.url).toBe("http://gateway/api/v1/admin/users");
      expect(calls[0]!.init.method).toBeUndefined();
      expect(calls[0]!.init.body).toBeUndefined();
      expect(calls[0]!.init.headers).toEqual({});
    });

    it("drops one trailing slash from the gateway's address, and keeps a path in it", async () => {
      await new Client("http://gateway/").users.list();
      await new Client("https://proxy.example/scadex/").users.list();

      expect(calls.map(call => call.url)).toEqual([
        "http://gateway/api/v1/admin/users",
        "https://proxy.example/scadex/api/v1/admin/users",
      ]);
    });

    it("sends the signed-in user's token as a bearer token, on reads and writes alike", async () => {
      signedInWith("tok-123");

      await client.users.list();
      await client.users.delete("u1");

      expect(calls.map(call => call.init.headers.Authorization)).toEqual(["Bearer tok-123", "Bearer tok-123"]);
    });

    it("sends an API key given to the client as a bearer token, ahead of a stored token and with no browser at all", async () => {
      const scripted = new Client("http://gateway", { apiKey: "scx_abc" });

      await scripted.users.list();
      signedInWith("tok-123");
      await scripted.users.delete("u1");

      expect(calls.map(call => call.init.headers.Authorization)).toEqual(["Bearer scx_abc", "Bearer scx_abc"]);
    });

    it("treats an empty API key as none", async () => {
      await new Client("http://gateway", { apiKey: "" }).users.list();

      expect(calls[0]!.init.headers).not.toHaveProperty("Authorization");
    });

    it("sends no Authorization header at all once the token is gone", async () => {
      signedInWith("");

      await client.users.list();

      expect(calls[0]!.init.headers).not.toHaveProperty("Authorization");
    });

    it("says the body is JSON only when there is one", async () => {
      await client.users.list();
      await client.users.delete("u1");
      await client.users.setRole("u1", "operator");

      expect(calls.map(call => call.init.headers["Content-Type"])).toEqual([undefined, undefined, "application/json"]);
      expect(JSON.parse(String(calls[2]!.init.body))).toEqual({ role: "operator" });
    });

    it("adds the headers a call asks for, such as the setup token, beside the content type", async () => {
      await client.users.create({ email: "a@b.c", name: "A", password: "pw" }, { setupToken: "setup-1" });
      await client.users.create({ email: "a@b.c", name: "A", password: "pw" });

      expect(calls[0]!.init.headers).toEqual({ "Content-Type": "application/json", "X-Setup-Token": "setup-1" });
      expect(calls[1]!.init.headers).toEqual({ "Content-Type": "application/json" });
    });

    it("lets a call replace the JSON content type, as sending a raw backup does", async () => {
      const backup = new Blob([new Uint8Array([1, 2, 3])]);

      await client.restore.stage(backup);

      expect(calls[0]!.init.headers["Content-Type"]).toBe("application/octet-stream");
      expect(calls[0]!.init.body).toBe(backup);
    });

    it("sends the passphrase of an encrypted backup beside it, and nothing when there is none", async () => {
      const backup = new Blob([new Uint8Array([1, 2, 3])]);

      await client.restore.stage(backup, "a long enough passphrase");
      await client.restore.stage(backup);

      expect(calls[0]!.init.headers["X-Backup-Passphrase"]).toBe("a long enough passphrase");
      expect(calls[1]!.init.headers["X-Backup-Passphrase"]).toBeUndefined();
    });
  });

  describe("what comes back", () => {
    it.each([
      ["a JSON body", () => json({ needsSetup: true }), { needsSetup: true }],
      ["a JSON body with a charset", () => new Response('{"a":1}', { headers: { "content-type": "application/json; charset=utf-8" } }), { a: 1 }],
      ["a JSON null", () => json(null), null],
      ["a JSON list", () => json([1, 2]), [1, 2]],
    ])("reads %s", async (_label, answer, expected) => {
      reply = answer;

      expect(await client.admin.checkSetup()).toEqual(expected);
    });

    it.each([
      ["no content", () => new Response(null, { status: 204 })],
      ["an empty body that says so", () => new Response(null, { status: 200, headers: { "content-length": "0", "content-type": "application/json" } })],
      ["a body that is not JSON", () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } })],
      ["a body with no content type", () => new Response(new Uint8Array([1, 2]), { status: 200 })],
    ])("gives nothing for %s, without trying to read it", async (_label, answer) => {
      reply = answer;

      expect(await client.admin.checkSetup()).toBeUndefined();
    });
  });

  describe("an error from the gateway", () => {
    it("is a ScadexApiError that carries the status and the body, and says why in its message", async () => {
      const body = { message: "The last administrator cannot be removed.", extra: 1 };
      reply = () => json(body, 409, "Conflict");

      const error = await client.users.delete("u1").catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ScadexApiError);
      expect(error).toBeInstanceOf(Error);
      expect(error).toMatchObject({ name: "ScadexApiError", status: 409, message: "HTTP 409: The last administrator cannot be removed.", body });
    });

    it("says why from a module's {error: {message}} envelope too, and keeps the whole body for the caller to read its code and fields", async () => {
      const body = { error: { code: "validation_error", message: "Some fields need attention.", fields: [{ field: "id", message: "Use lowercase letters." }] } };
      reply = () => json(body, 400, "Bad Request");

      const error = (await client.admin.checkSetup().catch((e: unknown) => e)) as ScadexApiError;

      expect(error).toMatchObject({ status: 400, message: "HTTP 400: Some fields need attention.", body });
    });

    it("falls back to the status text when the envelope has no message", async () => {
      reply = () => json({ error: { code: "x" } }, 502, "Bad Gateway");

      const error = (await client.admin.checkSetup().catch((e: unknown) => e)) as ScadexApiError;

      expect(error.message).toBe("HTTP 502: Bad Gateway");
    });

    it.each([
      ["a body that is not JSON", () => new Response("boom", { status: 500, statusText: "Internal Server Error" }), "HTTP 500: Internal Server Error", null],
      ["no body", () => new Response(null, { status: 401, statusText: "Unauthorized" }), "HTTP 401: Unauthorized", null],
      ["a message that is not text", () => json({ message: 5 }, 403, "Forbidden"), "HTTP 403: Forbidden", { message: 5 }],
      ["no message", () => json({ error: "nope" }, 404, "Not Found"), "HTTP 404: Not Found", { error: "nope" }],
      ["an empty message", () => json({ message: "" }, 400, "Bad Request"), "HTTP 400: ", { message: "" }],
    ])("falls back to the status text for %s", async (_label, answer, message, body) => {
      reply = answer;

      const error = (await client.admin.checkSetup().catch((e: unknown) => e)) as ScadexApiError;

      expect(error).toBeInstanceOf(ScadexApiError);
      expect(error.message).toBe(message);
      expect(error.body).toEqual(body);
    });

    it("hands the screen on the gateway to a caller whose save lost to someone else's", async () => {
      const current = { id: "v1", name: "Overview", updatedAt: "2026-01-01T00:00:00Z" };
      reply = () => json({ message: "Changed by someone else.", current }, 409, "Conflict");

      const error = (await client.views.save("v1", { components: [], baseUpdatedAt: "2025-12-31T00:00:00Z" }).catch((e: unknown) => e)) as ScadexApiError;

      expect(error.status).toBe(409);
      expect((error.body as { current: unknown }).current).toEqual(current);
    });

    it("lets a failed connection through as it is, rather than as a gateway answer", async () => {
      const failure = new TypeError("fetch failed");
      reply = () => { throw failure; };

      const error = await client.admin.checkSetup().catch((e: unknown) => e);

      expect(error).toBe(failure);
      expect(error).not.toBeInstanceOf(ScadexApiError);
    });
  });

  describe("waiting for an answer", () => {
    /** A gateway that never answers: the request only ends because its signal was aborted. */
    const silentGateway = () => {
      vi.useFakeTimers();
      reply = ({ init }) => new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
      });
    };

    it("gives up on a gateway that says nothing for 30 seconds", async () => {
      silentGateway();

      const outcome = expect(client.users.list()).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(29_999);
      expect(calls[0]!.init.signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      await outcome;
      expect(calls[0]!.init.signal.aborted).toBe(true);
    });

    it("gives the actions that apply a whole project five minutes, not thirty seconds", async () => {
      silentGateway();

      const outcome = expect(client.versionControl.checkout("main")).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(60_000);
      expect(calls[0]!.init.signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(240_000);

      await outcome;
      expect(calls[0]!.init.signal.aborted).toBe(true);
    });

    it("waits 45 seconds, not 30, for a database to answer a query", async () => {
      silentGateway();

      const outcome = expect(client.dashboards.preview({ connectionId: "c1", sql: "select 1" } as never)).rejects.toMatchObject({ name: "AbortError" });
      await vi.advanceTimersByTimeAsync(44_999);
      expect(calls[0]!.init.signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      await outcome;
    });

    it("leaves no timer running after an answer, an error or a failure", async () => {
      vi.useFakeTimers();

      await client.users.list();
      expect(vi.getTimerCount()).toBe(0);

      reply = () => json({ message: "no" }, 500);
      await client.users.list().catch(() => undefined);
      expect(vi.getTimerCount()).toBe(0);

      reply = () => { throw new TypeError("fetch failed"); };
      await client.users.list().catch(() => undefined);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("logging", () => {
    it("is silent unless the client was made with debug on", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

      await client.users.list();

      expect(log).not.toHaveBeenCalled();
    });

    it("says what it is requesting when debug is on", async () => {
      const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

      await new Client("http://gateway", { debug: true }).users.delete("u1");

      const lines = log.mock.calls.map(args => args.join(" "));
      expect(lines.some(line => line.includes("DELETE") && line.includes("http://gateway/api/v1/admin/users/u1"))).toBe(true);
    });
  });

  describe("following a module's log", () => {
    const encoder = new TextEncoder();
    const entry = (message: string) => ({ id: 1, at: "2026-01-01T00:00:00Z", level: "Information", instance: null, message, exception: null });
    const frame = (message: string) => `event: log\ndata: ${JSON.stringify(entry(message))}\n\n`;
    /** A stream that sends each chunk, then ends or fails as the test says. */
    const stream = (chunks: string[], failure?: Error) => {
      let next = 0;
      return new ReadableStream<Uint8Array>({
        pull(controller) {
          if (next < chunks.length) controller.enqueue(encoder.encode(chunks[next++]));
          else if (failure) controller.error(failure);
          else controller.close();
        },
      });
    };

    it("asks for an event stream with the filters that are set, as the signed-in user", async () => {
      signedInWith("tok-9");
      const controller = new AbortController();
      reply = () => new Response(stream([]), { status: 200, headers: { "content-type": "text/event-stream" } });

      await client.modules.followLogs("io.x/y", { level: "warning", after: 0, signal: controller.signal }, () => undefined);

      expect(calls[0]!.url).toBe("http://gateway/api/v1/runtime/modules/io.x%2Fy/logs/stream?level=warning&after=0");
      expect(calls[0]!.init.headers).toEqual({ Accept: "text/event-stream", Authorization: "Bearer tok-9" });
      expect(calls[0]!.init.signal).toBe(controller.signal);
    });

    it("hands on the entries that arrived before a stream broke, then fails with what broke it", async () => {
      const broken = new Error("network lost");
      reply = () => new Response(stream([frame("one"), frame("two")], broken), { status: 200 });
      const seen: string[] = [];

      await expect(client.modules.followLogs("io.x", {}, e => seen.push(e.message))).rejects.toBe(broken);

      expect(seen).toEqual(["one", "two"]);
    });
  });
});

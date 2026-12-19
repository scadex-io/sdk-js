import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScadexClient } from "./scadex-client.js";
import type { TagValueMessage, WsState } from "./websocket.js";

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  static get last(): FakeSocket { return FakeSocket.instances[FakeSocket.instances.length - 1]!; }
  readyState = 0;
  closed = false;
  sent: { event: string; data: Record<string, unknown> }[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor(readonly url: string) { FakeSocket.instances.push(this); }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.closed = true; this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = 1; this.onopen?.(); }
  receive(event: string, data?: unknown) { this.onmessage?.({ data: JSON.stringify({ event, data }) }); }
  framesOf(event: string) { return this.sent.filter(frame => frame.event === event); }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let urls: string[];

beforeEach(() => {
  urls = [];
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "https:", host: "plant.example" });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    urls.push(url);
    return json([]);
  }));
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("ScadexClient's REST side", () => {
  it("talks to the gateway it was given, with or without a trailing slash", async () => {
    await new ScadexClient("http://gateway/").views.list();
    await new ScadexClient("http://gateway").views.list();

    expect(urls).toEqual(["http://gateway/api/v1/views", "http://gateway/api/v1/views"]);
  });

  it("keeps the deprecated screens as another name for views", async () => {
    const client = new ScadexClient("http://gateway");

    expect(client.screens).toBe(client.views);
    await client.screens.list();
    expect(urls).toEqual(["http://gateway/api/v1/views"]);
  });

  it("hands out the same object each time, so a component can depend on it", () => {
    const client = new ScadexClient("http://gateway");

    expect(client.tags).toBe(client.tags);
    expect(client.alarms).toBe(client.alarms);
    expect(client.udt).toBe(client.udt);
  });

  it("asks who is asking through whoami", async () => {
    await new ScadexClient("http://gateway").whoami();

    expect(urls).toEqual(["http://gateway/api/v1/whoami"]);
  });

  it("logs its requests only when asked to", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    await new ScadexClient("http://gateway").views.list();
    expect(log).not.toHaveBeenCalled();
    await new ScadexClient("http://gateway", { debug: true }).views.list();
    expect(log).toHaveBeenCalled();
  });

  it.each([
    "tags", "tagProviders", "modules", "alarms", "historian", "cron", "mqttBroker", "modbusServer", "drivers", "opc", "mqtt", "users", "roles", "audit",
    "logs", "diagnostics", "apiKeys", "identityProviders", "databases", "clients", "storage", "loginProviders", "reports", "dashboards",
    "queries", "callHome", "eventStreams", "alarmPipelines", "restore", "versionControl", "scriptConsole", "views", "screens",
    "udt", "prefs", "appSettings", "startScreens", "admin", "status", "licensing", "licensingService",
  ] as const)("has %s", name => {
    const client = new ScadexClient("http://gateway");

    expect(["object", "function"]).toContain(typeof client[name]);
    expect(client[name]).not.toBeNull();
  });
});

describe("ScadexClient's live side", () => {
  it("opens no socket until it is started, then one on the page's own host", () => {
    const client = new ScadexClient("http://gateway");
    expect(FakeSocket.instances).toEqual([]);
    expect(client.getConnectionState()).toBe("disconnected");
    expect(client.getConnectionLifecycle()).toBe("idle");

    client._start();

    expect(FakeSocket.instances).toHaveLength(1);
    expect(FakeSocket.last.url).toBe("wss://plant.example/sync");
    expect(client.getConnectionState()).toBe("connecting");
    expect(client.getConnectionLifecycle()).toBe("connecting");
    expect(client.isConnected()).toBe(false);
  });

  it("reports the connection as it opens, drops and is stopped, to everyone who asked to hear", () => {
    vi.useFakeTimers();
    const client = new ScadexClient("http://gateway");
    const heard: WsState[] = [];
    const stopHearing = client.onConnectionStateChange(state => heard.push(state));

    client._start();
    FakeSocket.last.open();
    expect(client.isConnected()).toBe(true);
    expect(client.getConnectionLifecycle()).toBe("open");

    FakeSocket.last.onclose?.();
    expect(client.getConnectionLifecycle()).toBe("reconnecting");

    vi.advanceTimersByTime(3000);
    FakeSocket.last.open();
    client._stop();
    expect(client.getConnectionLifecycle()).toBe("closed");
    expect(client.isConnected()).toBe(false);

    expect(heard).toEqual(["connecting", "connected", "disconnected", "connecting", "connected", "disconnected"]);

    stopHearing();
    client._start();
    expect(heard).toHaveLength(6);
  });

  it("closes its socket when stopped, and does not reconnect until started again", () => {
    vi.useFakeTimers();
    const client = new ScadexClient("http://gateway");
    client._start();
    const socket = FakeSocket.last;
    socket.open();

    client._stop();
    vi.advanceTimersByTime(60_000);

    expect(socket.closed).toBe(true);
    expect(FakeSocket.instances).toHaveLength(1);

    client._start();
    expect(FakeSocket.instances).toHaveLength(2);
  });

  it("drops the socket and connects again at once on reconnect, even from stopped", () => {
    const client = new ScadexClient("http://gateway");
    client._start();
    const first = FakeSocket.last;
    first.open();

    client.reconnect();
    expect(first.closed).toBe(true);
    expect(FakeSocket.instances).toHaveLength(2);
    expect(client.getConnectionState()).toBe("connecting");

    client._stop();
    client.reconnect();
    expect(FakeSocket.instances).toHaveLength(3);
    expect(client.getConnectionState()).toBe("connecting");
  });

  describe("once connected", () => {
    let client: ScadexClient;
    let socket: FakeSocket;
    beforeEach(() => {
      // Writes and reads wait on timers of their own; they must not outlive the test.
      vi.useFakeTimers();
      client = new ScadexClient("http://gateway");
      client._start();
      socket = FakeSocket.last;
      socket.open();
    });
    afterEach(() => client._stop());

    it("subscribes to a tag, delivers its values and lets go when told to", () => {
      const seen: unknown[] = [];

      const stop = client.subscribe("[P]A.B", message => seen.push(message.value));
      socket.receive("tag.value", { path: "[P]A.B", value: 4, quality: "Good", timestamp: 1 } satisfies TagValueMessage);
      stop();

      expect(socket.framesOf("tag.subscribe")).toEqual([{ event: "tag.subscribe", data: { path: "[P]A.B" } }]);
      expect(seen).toEqual([4]);
      expect(socket.framesOf("tag.unsubscribe")).toHaveLength(1);
    });

    it("writes a tag, which is under way until the gateway confirms it", async () => {
      const write = client.write("A", 9);

      expect(client.isWriting("A")).toBe(true);
      expect(socket.framesOf("tag.write")).toEqual([{ event: "tag.write", data: { path: "A", value: 9 } }]);
      socket.receive("tag.write", "Wrote tag: A");
      await expect(write).resolves.toBeUndefined();
    });

    it("reads recorded values: up to 1000 points, or what the caller asks for, as a chart if it says so", () => {
      void client.replay("A", 1, 2);
      void client.replay("B", 1, 2, 300, { resolution: "chart" });

      expect(socket.framesOf("tag.replay").map(frame => frame.data)).toEqual([
        { path: "A", start: 1, end: 2, maxPoints: 1000 },
        { path: "B", start: 1, end: 2, maxPoints: 300, resolution: "chart" },
      ]);
    });

    it("passes on alarm frames and changes to the tag tree", () => {
      const frames: string[] = [];
      const changes: (string[] | null)[] = [];
      client.subscribeAlarms(frame => frames.push(frame.event));
      client.onTagsChanged(parents => changes.push(parents));

      socket.receive("alarm.snapshot", { alarms: [] });
      socket.receive("tags.changed", { parents: ["[P]A"] });

      expect(socket.framesOf("alarm.subscribe")).toHaveLength(1);
      expect(frames).toEqual(["alarm.snapshot"]);
      expect(changes).toEqual([["[P]A"]]);
    });

    it("runs a screen script on the gateway by its address", async () => {
      const run = client.screenEvent({ screenId: "s1", componentLocalId: "c1", event: "click" });
      const frame = socket.framesOf("screen.event")[0]!;

      socket.receive("screen.event", { requestId: frame.data.requestId, ok: true, directives: [], errors: [] });

      expect(frame.data).toMatchObject({ screenId: "s1", componentLocalId: "c1", event: "click" });
      await expect(run).resolves.toMatchObject({ ok: true });
    });

    it("starts, pauses, resumes and stops a replay, and says where it is", () => {
      const seen: (string | null)[] = [];
      client.onReplayChange(state => seen.push(state?.phase ?? null));
      expect(client.isReplaying()).toBe(false);
      expect(client.getReplay()).toBeNull();

      const id = client.startReplay({ start: 1000, end: 5000 });
      expect(client.isReplaying()).toBe(true);
      expect(client.getReplay()).toMatchObject({ id, start: 1000, end: 5000, phase: "starting" });
      client.pauseReplay();
      client.resumeReplay();
      client.stopReplay();

      expect(socket.sent.filter(frame => frame.event.startsWith("replay.")).map(frame => frame.event))
        .toEqual(["replay.start", "replay.pause", "replay.resume", "replay.stop"]);
      expect(client.isReplaying()).toBe(false);
      expect(seen).toEqual(["starting", null]);
    });

    it("says the present is now when it is not replaying, and the replay's moment while it is", () => {
      vi.setSystemTime(10_000_000);
      expect(client.now()).toBe(10_000_000);

      const id = client.startReplay({ start: 1_000, end: 5_000 });
      socket.receive("replay.status", { id, state: "playing", opened: true, position: 2_000 });

      expect(client.now()).toBe(2_000);
      vi.advanceTimersByTime(1_500);
      expect(client.now()).toBe(3_500);
      vi.advanceTimersByTime(10_000);
      expect(client.now()).toBe(5_000);
    });

    it("refuses to write, and says so to whoever listens, while a replay is on", async () => {
      const blocked: string[] = [];
      client.onReplayBlocked(info => blocked.push(`${info.action}:${info.path}`));
      client.startReplay({ start: 1 });

      await expect(client.write("A", 1)).rejects.toThrow("Replay is on");

      expect(blocked).toEqual(["write:A"]);
      expect(socket.framesOf("tag.write")).toEqual([]);
    });
  });
});

describe("ScadexClient alarms", () => {
  it("reads the outstanding alarms and the history from the gateway while live", async () => {
    vi.mocked(fetch).mockImplementation(async url => { urls.push(String(url)); return json({ events: [], nextBefore: null }); });
    const client = new ScadexClient("http://gateway");

    await client.alarms.active();
    await client.alarms.history({ limit: 5 });

    expect(urls).toEqual(["http://gateway/api/v1/alarms/active", "http://gateway/api/v1/alarms/history?limit=5"]);
  });
});

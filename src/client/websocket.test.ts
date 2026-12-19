import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketManager, applyAlarmFrame } from "./websocket";
import type { Alarm, AlarmFrame } from "../types/index";

const alarm = (over: Partial<Alarm> = {}): Alarm => ({
  id: "a",
  tagId: "t",
  tagPath: "plant.level",
  name: "High",
  severity: 500,
  condition: "greater",
  setpoint: 10,
  deadband: 0,
  onDelayMs: 0,
  enabled: true,
  state: "active",
  occurrenceId: "o1",
  pendingSince: null,
  activatedAt: 1,
  acknowledgedAt: null,
  acknowledgedBy: null,
  acknowledgedByName: null,
  clearedAt: null,
  value: 11,
  quality: "Good",
  valueTimestamp: 1,
  stale: false,
  ...over,
});

describe("applyAlarmFrame", () => {
  it("replaces the list on a snapshot, most severe first", () => {
    const low = alarm({ id: "low", severity: 100 });
    const high = alarm({ id: "high", severity: 900 });
    const next = applyAlarmFrame([alarm({ id: "old" })], { event: "alarm.snapshot", data: { alarms: [low, high] } });
    expect(next.map(a => a.id)).toEqual(["high", "low"]);
  });

  it("adds and updates an alarm that is still outstanding", () => {
    const added = applyAlarmFrame([], { event: "alarm.active", data: alarm() });
    expect(added).toHaveLength(1);
    const acked = applyAlarmFrame(added, { event: "alarm.acknowledged", data: alarm({ state: "acknowledged" }) });
    expect(acked.map(a => a.state)).toEqual(["acknowledged"]);
  });

  it("keeps a cleared alarm until it is acknowledged", () => {
    const cleared = applyAlarmFrame([alarm()], { event: "alarm.cleared", data: alarm({ state: "cleared" }) });
    expect(cleared.map(a => a.state)).toEqual(["cleared"]);
    expect(applyAlarmFrame(cleared, { event: "alarm.acknowledged", data: alarm({ state: "normal" }) })).toEqual([]);
  });

  it("drops an alarm that is removed or back to normal", () => {
    expect(applyAlarmFrame([alarm()], { event: "alarm.removed", data: alarm({ state: "normal" }) })).toEqual([]);
    expect(applyAlarmFrame([alarm()], { event: "alarm.cleared", data: alarm({ state: "normal" }) })).toEqual([]);
  });
});

describe("WebSocketManager alarms", () => {
  class FakeSocket {
    static OPEN = 1;
    static last: FakeSocket;
    readyState = FakeSocket.OPEN;
    sent: { event: string; data: unknown }[] = [];
    onopen?: () => void;
    onmessage?: (e: { data: string }) => void;
    onclose?: () => void;
    onerror?: () => void;
    constructor() { FakeSocket.last = this; }
    send(text: string) { this.sent.push(JSON.parse(text)); }
    close() { this.onclose?.(); }
    deliver(frame: AlarmFrame) { this.onmessage?.({ data: JSON.stringify(frame) }); }
  }

  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
  });
  afterEach(() => vi.unstubAllGlobals());

  const connected = () => {
    const manager = new WebSocketManager();
    manager.resume();
    FakeSocket.last.onopen?.();
    return manager;
  };

  it("subscribes once there is a listener and unsubscribes after the last", () => {
    const manager = connected();
    expect(FakeSocket.last.sent).toEqual([]);

    const stop = manager.subscribeAlarms(() => {});
    const stopOther = manager.subscribeAlarms(() => {});
    expect(FakeSocket.last.sent.filter(m => m.event === "alarm.subscribe")).toHaveLength(2);

    stop();
    expect(FakeSocket.last.sent.some(m => m.event === "alarm.unsubscribe")).toBe(false);
    stopOther();
    expect(FakeSocket.last.sent.some(m => m.event === "alarm.unsubscribe")).toBe(true);
    manager.disconnect();
  });

  it("keeps the new socket when an old one finishes closing after a restart", () => {
    const manager = connected();
    const old = FakeSocket.last;
    // A real socket reports its close later, once the replacement already exists.
    old.close = () => {};
    manager.disconnect();
    manager.resume();
    const replacement = FakeSocket.last;
    expect(replacement).not.toBe(old);

    old.onclose?.();
    replacement.onopen?.();

    expect(manager.getState()).toBe("connected");
    manager.resume();
    expect(FakeSocket.last).toBe(replacement);
    manager.disconnect();
  });

  it("rejects a replay as soon as the gateway says it failed", async () => {
    const manager = connected();
    const replay = manager.replay("plant.a", 5, 10);
    const other = manager.replay("plant.b", 5, 10);

    FakeSocket.last.onmessage?.({ data: JSON.stringify({ event: "tag.replay.error", data: { path: "plant.a", start: 5, end: 10, error: "No history" } }) });

    await expect(replay).rejects.toThrow("No history");
    FakeSocket.last.onmessage?.({ data: JSON.stringify({ event: "tag.replay", data: { path: "plant.b", start: 5, end: 10, points: [], samples: 0 } }) });
    await expect(other).resolves.toMatchObject({ path: "plant.b" });
    manager.disconnect();
  });

  it("says a read is for a chart only when it is, so a table or an export keeps getting its own number of points", () => {
    const manager = connected();
    const sent = () => FakeSocket.last.sent.at(-1) as { event: string; data: Record<string, unknown> };

    void manager.replay("plant.a", 5, 10, 720, { resolution: "chart" });
    expect(sent()).toMatchObject({ event: "tag.replay", data: { path: "plant.a", start: 5, end: 10, maxPoints: 720, resolution: "chart" } });

    void manager.replay("plant.a", 5, 11, 720);
    expect(sent().data).not.toHaveProperty("resolution");

    // The two are different reads of the same range, so one is not handed the other's answer.
    const chart = manager.replay("plant.b", 5, 10, 100, { resolution: "chart" });
    const exact = manager.replay("plant.b", 5, 10, 100);
    expect(chart).not.toBe(exact);
    manager.disconnect();
  });

  it("sends replay controls and keeps recorded values apart from live ones", () => {
    const manager = connected();
    const values: string[] = [];
    const states: string[] = [];
    const live: string[] = [];
    manager.onReplayValue(message => values.push(`${message.id}:${message.path}`));
    manager.onReplayStatus(message => states.push(message.state));
    manager.subscribe("plant.a", message => live.push(message.path));

    const id = manager.startReplay({ start: 5, end: 10, paths: ["plant.*"] });
    manager.pauseReplay();
    manager.resumeReplay();
    manager.stopReplay();
    expect(FakeSocket.last.sent.filter(m => m.event.startsWith("replay.")).map(m => m.event))
      .toEqual(["replay.start", "replay.pause", "replay.resume", "replay.stop"]);
    expect(FakeSocket.last.sent.find(m => m.event === "replay.start")?.data).toEqual({ id, start: 5, end: 10, paths: ["plant.*"] });

    const deliver = (event: string, data: unknown) => FakeSocket.last.onmessage?.({ data: JSON.stringify({ event, data }) });
    deliver("replay.value", { id, path: "plant.a", value: 1, quality: "Good", timestamp: 6 });
    deliver("replay.status", { id, state: "finished" });
    expect(values).toEqual([`${id}:plant.a`]);
    expect(states).toEqual(["finished"]);
    // A recorded value is never delivered as the tag's live one.
    expect(live).toEqual([]);
    manager.disconnect();
  });

  it("delivers alarm frames to listeners", () => {
    const manager = connected();
    const seen: string[] = [];
    manager.subscribeAlarms(frame => seen.push(frame.event));

    FakeSocket.last.deliver({ event: "alarm.snapshot", data: { alarms: [] } });
    FakeSocket.last.deliver({ event: "alarm.active", data: alarm() });

    expect(seen).toEqual(["alarm.snapshot", "alarm.active"]);
    manager.disconnect();
  });

  it("asks for a fresh snapshot after reconnecting", () => {
    vi.useFakeTimers();
    try {
      const manager = connected();
      manager.subscribeAlarms(() => {});
      const first = FakeSocket.last;

      first.onclose?.();
      vi.advanceTimersByTime(3000);
      expect(FakeSocket.last).not.toBe(first);
      FakeSocket.last.onopen?.();

      expect(FakeSocket.last.sent.map(m => m.event)).toEqual(["alarm.subscribe"]);
      manager.disconnect();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("WebSocketManager tag subscriptions", () => {
  class FakeSocket {
    static OPEN = 1;
    static last: FakeSocket;
    readyState = FakeSocket.OPEN;
    sent: { event: string; data: { path?: string } }[] = [];
    onopen?: () => void;
    onmessage?: (e: { data: string }) => void;
    onclose?: () => void;
    onerror?: () => void;
    constructor() { FakeSocket.last = this; }
    send(text: string) { this.sent.push(JSON.parse(text)); }
    close() { this.onclose?.(); }
    value(path: string, value: unknown) {
      this.onmessage?.({ data: JSON.stringify({ event: "tag.value", data: { path, value, quality: "Good", timestamp: 1 } }) });
    }
  }

  beforeEach(() => {
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
  });
  afterEach(() => vi.unstubAllGlobals());

  const frames = (event: string, path: string) => FakeSocket.last.sent.filter(m => m.event === event && m.data?.path === path).length;

  it("passes on which folders of the tag tree changed, and everything after a reconnect", () => {
    const manager = new WebSocketManager();
    const heard: (string[] | null)[] = [];
    manager.onTagsChanged(parents => heard.push(parents));
    manager.resume();
    FakeSocket.last.onopen?.();
    expect(heard).toEqual([]);
    FakeSocket.last.onmessage?.({ data: JSON.stringify({ event: "tags.changed", data: { parents: ["[system]clients", ""] } }) });
    FakeSocket.last.onmessage?.({ data: JSON.stringify({ event: "tags.changed", data: { parents: null } }) });
    expect(heard).toEqual([["[system]clients", ""], null]);
    FakeSocket.last.onopen?.();
    expect(heard.at(-1)).toBeNull();
  });

  it("says the views changed when the gateway does, and after a reconnect, but not when it first opens", () => {
    const manager = new WebSocketManager();
    let heard = 0;
    const stop = manager.onViewsChanged(() => { heard++; });
    manager.resume();
    FakeSocket.last.onopen?.();
    expect(heard).toBe(0);
    FakeSocket.last.onmessage?.({ data: JSON.stringify({ event: "views.changed", data: {} }) });
    expect(heard).toBe(1);
    FakeSocket.last.onopen?.();
    expect(heard).toBe(2);
    stop();
    FakeSocket.last.onmessage?.({ data: JSON.stringify({ event: "views.changed", data: {} }) });
    expect(heard).toBe(2);
  });

  it("asks the gateway once per tag however many listen, and lets go after the last", () => {
    const manager = new WebSocketManager();
    manager.resume();
    FakeSocket.last.onopen?.();

    const stopA = manager.subscribe("Oven.Temp", () => {});
    const stopB = manager.subscribe("Oven.Temp", () => {});
    expect(frames("tag.subscribe", "Oven.Temp")).toBe(1);

    stopA();
    expect(frames("tag.unsubscribe", "Oven.Temp")).toBe(0);
    stopB();
    expect(frames("tag.unsubscribe", "Oven.Temp")).toBe(1);
    manager.disconnect();
  });

  it("hands a later listener the value already known, without asking again", () => {
    const manager = new WebSocketManager();
    manager.resume();
    FakeSocket.last.onopen?.();

    const first = vi.fn();
    const stop = manager.subscribe("Oven.Temp", first);
    FakeSocket.last.value("Oven.Temp", 182.5);
    expect(first).toHaveBeenLastCalledWith(expect.objectContaining({ value: 182.5 }));

    const second = vi.fn();
    const stopSecond = manager.subscribe("Oven.Temp", second);
    expect(second).toHaveBeenCalledWith(expect.objectContaining({ value: 182.5 }));
    expect(frames("tag.subscribe", "Oven.Temp")).toBe(1);
    stop(); stopSecond();
    manager.disconnect();
  });
});

describe("WebSocketManager connection lifecycle", () => {
  class FakeSocket {
    static OPEN = 1;
    static all: FakeSocket[] = [];
    readyState = FakeSocket.OPEN;
    onopen?: () => void;
    onmessage?: (e: { data: string }) => void;
    onclose?: () => void;
    onerror?: () => void;
    closed = false;
    constructor() { FakeSocket.all.push(this); }
    send() {}
    close() { this.closed = true; this.onclose?.(); }
    static get last() { return FakeSocket.all[FakeSocket.all.length - 1]!; }
  }

  beforeEach(() => {
    FakeSocket.all = [];
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  const started = () => {
    const manager = new WebSocketManager();
    const heard: string[] = [];
    manager.onStateChange(state => heard.push(state));
    manager.resume();
    return { manager, heard };
  };

  it("walks idle, connecting, open", () => {
    const manager = new WebSocketManager();
    expect(manager.getLifecycle()).toBe("idle");
    expect(manager.getState()).toBe("disconnected");
    manager.resume();
    expect(manager.getLifecycle()).toBe("connecting");
    expect(manager.getState()).toBe("connecting");
    FakeSocket.last.onopen?.();
    expect(manager.getLifecycle()).toBe("open");
    expect(manager.getState()).toBe("connected");
    manager.disconnect();
  });

  it("no longer says connected after disconnect()", () => {
    const { manager, heard } = started();
    FakeSocket.last.onopen?.();
    expect(manager.getState()).toBe("connected");

    manager.disconnect();

    expect(manager.isConnected()).toBe(false);
    expect(manager.getState()).toBe("disconnected");
    expect(manager.getLifecycle()).toBe("closed");
    expect(heard).toEqual(["connecting", "connected", "disconnected"]);
  });

  it("does not retry after disconnect(), however long it waits", () => {
    const { manager } = started();
    FakeSocket.last.onopen?.();
    manager.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(manager.getLifecycle()).toBe("closed");
  });

  it("tells listeners connecting, error, disconnected, connecting, as before, and retries after exactly 3 s", () => {
    const { manager, heard } = started();
    const first = FakeSocket.last;
    first.onerror?.();
    first.onclose?.();
    expect(heard).toEqual(["connecting", "error", "disconnected"]);
    expect(manager.getLifecycle()).toBe("reconnecting");

    vi.advanceTimersByTime(2999);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);
    expect(heard).toEqual(["connecting", "error", "disconnected", "connecting"]);
    manager.disconnect();
  });

  it("keeps retrying every 3 s for as long as the gateway is down", () => {
    const { manager } = started();
    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(FakeSocket.all).toHaveLength(attempt);
      FakeSocket.last.onclose?.();
      vi.advanceTimersByTime(3000);
    }
    expect(FakeSocket.all).toHaveLength(6);
    manager.disconnect();
  });

  it("cancels a waiting retry when disconnect() is called", () => {
    const { manager } = started();
    FakeSocket.last.onopen?.();
    FakeSocket.last.onclose?.();
    vi.advanceTimersByTime(1000);
    manager.disconnect();
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("connects at once on reconnect() and leaves no second retry behind", () => {
    const { manager } = started();
    FakeSocket.last.onopen?.();
    FakeSocket.last.onclose?.();
    expect(manager.getLifecycle()).toBe("reconnecting");

    manager.resume();
    expect(FakeSocket.all).toHaveLength(2);
    expect(manager.getLifecycle()).toBe("connecting");
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all).toHaveLength(2);
    manager.disconnect();
  });

  it("drops the live socket and connects again on a disconnect() and resume() pair", () => {
    const { manager, heard } = started();
    const live = FakeSocket.last;
    live.onopen?.();
    manager.disconnect();
    manager.resume();
    expect(live.closed).toBe(true);
    expect(FakeSocket.all).toHaveLength(2);
    expect(heard).toEqual(["connecting", "connected", "disconnected", "connecting"]);
    FakeSocket.last.onopen?.();
    expect(manager.getState()).toBe("connected");
    manager.disconnect();
  });

  it("ignores a socket that opens, errors or closes after it was replaced", () => {
    const { manager } = started();
    const old = FakeSocket.last;
    old.close = () => {};
    manager.disconnect();
    manager.resume();
    const replacement = FakeSocket.last;

    old.onopen?.();
    expect(manager.getState()).toBe("connecting");
    old.onerror?.();
    expect(manager.getState()).toBe("connecting");
    old.onclose?.();
    expect(manager.getState()).toBe("connecting");
    vi.advanceTimersByTime(10_000);
    expect(FakeSocket.all).toHaveLength(2);

    replacement.onopen?.();
    expect(manager.getState()).toBe("connected");
    manager.disconnect();
  });

  it("can be resumed after being stopped before it ever started", () => {
    const manager = new WebSocketManager();
    manager.disconnect();
    manager.connect();
    expect(FakeSocket.all).toHaveLength(0);
    manager.resume();
    expect(FakeSocket.all).toHaveLength(1);
    expect(manager.getLifecycle()).toBe("connecting");
    manager.disconnect();
  });

  it("reaches a provider that mounts after another one unmounted as disconnected, not connected", () => {
    // ScadexProvider starts from getConnectionState(); a stopped client must not claim a link it no longer has.
    const { manager } = started();
    FakeSocket.last.onopen?.();
    manager.disconnect();
    expect(manager.getState()).not.toBe("connected");
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScadexClient } from "./scadex-client";
import { ReplayModeError, REPLAY_ON_MESSAGE, WebSocketManager } from "./websocket";
import type { ReplayBlocked, ReplayNotice, TagValueMessage } from "./websocket";
import type { Alarm } from "../types/index";

class FakeSocket {
  static OPEN = 1;
  static last: FakeSocket;
  readyState = FakeSocket.OPEN;
  sent: { event: string; data: Record<string, unknown> }[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor() { FakeSocket.last = this; }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.onclose?.(); }
  deliver(event: string, data: unknown) { this.onmessage?.({ data: JSON.stringify({ event, data }) }); }
  events() { return this.sent.map(m => m.event); }
}

const alarm = (over: Partial<Alarm> = {}): Alarm => ({
  id: "a", tagId: "t", tagPath: "plant.level", name: "High", severity: 500, condition: "greater", setpoint: 10,
  deadband: 0, onDelayMs: 0, enabled: true, state: "active", occurrenceId: "o1", pendingSince: null, activatedAt: 1,
  acknowledgedAt: null, acknowledgedBy: null, acknowledgedByName: null, clearedAt: null, value: 11, quality: "Good",
  valueTimestamp: 1, stale: false, ...over,
});

const START = 1_700_000_000_000;

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

function connected() {
  const manager = new WebSocketManager();
  manager.resume();
  FakeSocket.last.onopen?.();
  return manager;
}

const live = (path: string, value: unknown, extra: Record<string, unknown> = {}) =>
  FakeSocket.last.deliver("tag.value", { path, value, quality: "Good", timestamp: Date.now(), ...extra });

/** Starts a replay and plays the gateway's part of opening it. */
function replaying(manager: WebSocketManager, values: Record<string, unknown> = {}, alarms: Alarm[] = []) {
  const id = manager.startReplay({ start: START });
  const socket = FakeSocket.last;
  for (const [path, value] of Object.entries(values)) {
    socket.deliver("replay.value", { id, path, value, quality: "Good", timestamp: START - 5_000, initial: true });
  }
  socket.deliver("replay.alarm", { id, kind: "snapshot", alarms });
  socket.deliver("replay.status", { id, state: "playing", start: START, position: START, sent: 0, opened: true });
  return id;
}

describe("replay mode: tags", () => {
  it("shows replayed values to the same subscribers as live ones, and keeps live ones from them", () => {
    const manager = connected();
    const seen: TagValueMessage[] = [];
    manager.subscribe("plant.a", message => seen.push(message));
    live("plant.a", "live-1");
    expect(seen.map(m => m.value)).toEqual(["live-1"]);

    const id = replaying(manager, { "plant.a": "then-1" });
    expect(seen.map(m => m.value)).toEqual(["live-1", "then-1"]);
    expect(seen.at(-1)).toMatchObject({ replayed: true, timestamp: START - 5_000, quality: "Good" });

    live("plant.a", "live-2");
    expect(seen.map(m => m.value)).toEqual(["live-1", "then-1"]);

    FakeSocket.last.deliver("replay.value", { id, path: "plant.a", value: "then-2", quality: "Good", timestamp: START + 1_000 });
    expect(seen.at(-1)).toMatchObject({ value: "then-2", replayed: true, timestamp: START + 1_000 });
    manager.disconnect();
  });

  it("swaps every subscriber to the opening state at once, not value by value", () => {
    const manager = connected();
    const a: unknown[] = [];
    const b: unknown[] = [];
    manager.subscribe("plant.a", m => a.push(m.value));
    manager.subscribe("plant.b", m => b.push(m.value));
    live("plant.a", "live-a");
    live("plant.b", "live-b");

    const id = manager.startReplay({ start: START });
    FakeSocket.last.deliver("replay.value", { id, path: "plant.a", value: "then-a", quality: "Good", timestamp: 1, initial: true });
    // Half the opening state is in: the screen still shows the present, not a mix of two moments.
    expect(a).toEqual(["live-a"]);
    FakeSocket.last.deliver("replay.value", { id, path: "plant.b", value: "then-b", quality: "Good", timestamp: 1, initial: true });
    FakeSocket.last.deliver("replay.status", { id, state: "playing", position: START, opened: true });
    expect(a).toEqual(["live-a", "then-a"]);
    expect(b).toEqual(["live-b", "then-b"]);
    manager.disconnect();
  });

  it("gives a tag subscribed during the replay its replayed value at once", () => {
    const manager = connected();
    replaying(manager, { "plant.late": 42 });
    live("plant.late", 7);

    const seen: unknown[] = [];
    manager.subscribe("plant.late", m => seen.push(m.value));

    expect(seen).toEqual([42]);
    manager.disconnect();
  });

  it("says a tag had no value at that moment rather than showing today's", () => {
    const manager = connected();
    const seen: TagValueMessage[] = [];
    manager.subscribe("plant.new", message => seen.push(message));
    live("plant.new", 5);

    replaying(manager, { "plant.other": 1 });

    expect(seen.at(-1)).toMatchObject({ path: "plant.new", value: null, quality: "Bad", replayed: true });
    expect(seen.at(-1)?.qualityDetail).toMatch(/No value was recorded/);
    manager.disconnect();
  });

  it("leaves tags a replay does not cover on their live value", () => {
    const manager = connected();
    const seen: Record<string, unknown[]> = { version: [], clock: [], mine: [], browser: [] };
    manager.subscribe("[system]version", m => seen.version!.push(m.value));
    manager.subscribe("[system]time", m => seen.clock!.push(m.value));
    manager.subscribe("ui.page", m => seen.mine!.push(m.value));
    manager.subscribe("[system]browser.language", m => seen.browser!.push(m.value));
    live("[system]version", "1.0");
    live("[system]time", "2026-11-03T14:02:11+01:00");
    live("ui.page", 1, { private: true });
    live("[system]browser.language", "nl");

    replaying(manager, { "[system]time": "2026-01-01T00:00:00+00:00" });
    live("[system]version", "1.1");
    live("[system]time", "2026-11-03T14:02:12+01:00");
    live("ui.page", 2, { private: true });
    live("[system]browser.language", "fr");

    expect(seen.version).toEqual(["1.0", "1.1"]);
    expect(seen.mine).toEqual([1, 2]);
    expect(seen.browser).toEqual(["nl", "fr"]);
    // The clock is the one [system] tag that is replayed: it shows the replayed moment, not the present.
    expect(seen.clock).toEqual(["2026-11-03T14:02:11+01:00", "2026-01-01T00:00:00+00:00"]);
    manager.disconnect();
  });

  it("goes back to the live values at once when the replay stops, including ones that moved meanwhile", () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("plant.a", m => seen.push(m.value));
    live("plant.a", "live-1");
    replaying(manager, { "plant.a": "then" });
    live("plant.a", "live-2");
    live("plant.a", "live-3");

    manager.stopReplay();

    expect(FakeSocket.last.events()).toContain("replay.stop");
    expect(seen).toEqual(["live-1", "then", "live-3"]);
    expect(manager.isReplaying()).toBe(false);
    // And values are live again from then on.
    live("plant.a", "live-4");
    expect(seen.at(-1)).toBe("live-4");
    manager.disconnect();
  });

  it("ignores frames of a replay that is no longer the current one", () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("plant.a", m => seen.push(m.value));
    const first = replaying(manager, { "plant.a": 1 });
    const second = replaying(manager, { "plant.a": 2 });

    FakeSocket.last.deliver("replay.value", { id: first, path: "plant.a", value: "stale", quality: "Good", timestamp: 1 });
    FakeSocket.last.deliver("replay.status", { id: first, state: "finished", position: 9 });

    expect(second).not.toBe(first);
    expect(seen.at(-1)).toBe(2);
    expect(manager.getReplay()?.phase).toBe("playing");
    manager.disconnect();
  });

  it("keeps what is on show while another replay opens, then replaces all of it", () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("plant.a", m => seen.push(m.value));
    replaying(manager, { "plant.a": "first" });

    const id = manager.startReplay({ start: START - 60_000 });
    expect(manager.getReplay()?.phase).toBe("starting");
    // New subscribers are still given the replayed value, not a flash of live.
    const late: unknown[] = [];
    manager.subscribe("plant.a", m => late.push(m.value));
    expect(late).toEqual(["first"]);

    FakeSocket.last.deliver("replay.status", { id, state: "playing", position: START - 60_000, opened: true });
    // plant.a had no value at the new start: that is what the screen now says.
    expect(seen.at(-1)).toBeNull();
    manager.disconnect();
  });
});

describe("replay mode: state and time", () => {
  it("reports the phases a replay goes through", () => {
    const manager = connected();
    const phases: (string | undefined)[] = [];
    manager.onReplayChange(state => phases.push(state?.phase));
    const id = manager.startReplay({ start: START, end: START + 60_000 });
    const socket = FakeSocket.last;
    expect(socket.sent.find(m => m.event === "replay.start")?.data).toEqual({ id, start: START, end: START + 60_000 });

    socket.deliver("replay.status", { id, state: "playing", position: START, opened: false });
    socket.deliver("replay.status", { id, state: "playing", position: START, opened: true });
    socket.deliver("replay.status", { id, state: "paused", position: START + 2_000, opened: true });
    socket.deliver("replay.status", { id, state: "playing", position: START + 2_000, opened: true, warning: "no alarms" });
    socket.deliver("replay.status", { id, state: "finished", position: START + 60_000, opened: true, warning: "no alarms" });

    expect(phases).toEqual(["starting", "starting", "playing", "paused", "playing", "finished"]);
    expect(manager.getReplay()).toMatchObject({ phase: "finished", position: START + 60_000, end: START + 60_000, warning: "no alarms" });
    manager.stopReplay();
    expect(phases.at(-1)).toBeUndefined();
    manager.disconnect();
  });

  it("carries the position on between reports while it plays, and holds it while paused", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const manager = connected();
    const id = replaying(manager);
    FakeSocket.last.deliver("replay.status", { id, state: "playing", position: START + 5_000, opened: true });

    expect(manager.now()).toBe(START + 5_000);
    vi.advanceTimersByTime(1_500);
    expect(manager.now()).toBe(START + 6_500);

    FakeSocket.last.deliver("replay.status", { id, state: "paused", position: START + 6_500, opened: true });
    vi.advanceTimersByTime(10_000);
    expect(manager.now()).toBe(START + 6_500);

    manager.stopReplay();
    expect(manager.now()).toBe(Date.now());
    manager.disconnect();
  });

  it("never carries the position past the end that was asked for", () => {
    vi.useFakeTimers();
    const manager = connected();
    const id = manager.startReplay({ start: START, end: START + 3_000 });
    FakeSocket.last.deliver("replay.status", { id, state: "playing", position: START + 2_000, opened: true });
    vi.advanceTimersByTime(60_000);
    expect(manager.now()).toBe(START + 3_000);
    manager.disconnect();
  });

  it("refuses to start while the connection is down", () => {
    const manager = new WebSocketManager();
    expect(() => manager.startReplay({ start: START })).toThrow(/connection/);
    expect(manager.isReplaying()).toBe(false);
  });

  it("goes back to live and says why when the gateway refuses the replay", () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("plant.a", m => seen.push(m.value));
    live("plant.a", "live");
    const notices: ReplayNotice[] = [];
    manager.onReplayNotice(notice => notices.push(notice));

    const id = manager.startReplay({ start: START });
    FakeSocket.last.deliver("replay.status", { id, state: "error", message: "The start is in the future." });

    expect(manager.isReplaying()).toBe(false);
    expect(notices).toEqual([{ kind: "refused", message: "The start is in the future." }]);
    // It never left live, so nothing needs restoring and writes were never blocked.
    expect(seen).toEqual(["live", "live"]);
    expect(() => manager.write("plant.a", 1)).not.toThrow();
    manager.disconnect();
  });

  it("stays in replay, showing what it reached, when the gateway stops it with an error", () => {
    const manager = connected();
    const id = replaying(manager, { "plant.a": 1 });
    const notices: ReplayNotice[] = [];
    manager.onReplayNotice(notice => notices.push(notice));

    FakeSocket.last.deliver("replay.status", { id, state: "error", position: START + 9_000, message: "The gateway could not read the recorded values." });

    expect(manager.getReplay()).toMatchObject({ phase: "error", position: START + 9_000 });
    expect(notices).toEqual([{ kind: "stopped-by-gateway", message: "The gateway could not read the recorded values." }]);
    expect(manager.isReplaying()).toBe(true);
    manager.disconnect();
  });

  it("starts the replay again from where it had got to after a reconnect, and pauses it again if it was paused", () => {
    vi.useFakeTimers();
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("plant.a", m => seen.push(m.value));
    const id = replaying(manager, { "plant.a": "then" });
    FakeSocket.last.deliver("replay.status", { id, state: "paused", position: START + 20_000, opened: true });

    const old = FakeSocket.last;
    old.onclose?.();
    vi.advanceTimersByTime(3_000);
    const fresh = FakeSocket.last;
    expect(fresh).not.toBe(old);
    fresh.onopen?.();

    const restart = fresh.sent.find(m => m.event === "replay.start");
    expect(restart?.data.start).toBe(START + 20_000);
    expect(restart?.data.id).not.toBe(id);
    expect(manager.getReplay()?.phase).toBe("starting");
    // Meanwhile the screen keeps what it was showing, and live values still do not get through.
    fresh.deliver("tag.value", { path: "plant.a", value: "live", quality: "Good", timestamp: 1 });
    expect(seen).toEqual(["then"]);

    fresh.deliver("replay.value", { id: restart!.data.id, path: "plant.a", value: "then", quality: "Good", timestamp: START + 1, initial: true });
    fresh.deliver("replay.status", { id: restart!.data.id, state: "playing", position: START + 20_000, opened: true });
    expect(fresh.events()).toContain("replay.pause");
    manager.disconnect();
  });
});

describe("replay mode: writes", () => {
  const blocked = (manager: WebSocketManager) => {
    const list: ReplayBlocked[] = [];
    manager.onReplayBlocked(item => list.push(item));
    return list;
  };

  it("refuses every write to a tag with the plain message, sends nothing and says so to the listener", async () => {
    const manager = connected();
    const list = blocked(manager);
    replaying(manager, { "plant.pump": 1 });
    const before = FakeSocket.last.sent.length;

    await expect(manager.write("plant.pump", 5)).rejects.toThrow("Replay is on. Return to live to change values.");
    await expect(manager.write("plant.pump", 5)).rejects.toBeInstanceOf(ReplayModeError);

    expect(FakeSocket.last.sent.length).toBe(before);
    expect(list).toEqual([
      { action: "write", path: "plant.pump", message: REPLAY_ON_MESSAGE },
      { action: "write", path: "plant.pump", message: REPLAY_ON_MESSAGE },
    ]);
    manager.disconnect();
  });

  it("does not show an optimistic value for a write it refused", async () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("plant.pump", m => seen.push(m.value));
    replaying(manager, { "plant.pump": 1 });

    await manager.write("plant.pump", 99).catch(() => {});

    expect(seen).toEqual([1]);
    expect(manager.isWriting("plant.pump")).toBe(false);
    manager.disconnect();
  });

  it("refuses screen scripts, which can write", async () => {
    const manager = connected();
    const list = blocked(manager);
    replaying(manager);

    await expect(manager.screenEvent({ screenId: "s", event: "click" })).rejects.toThrow(REPLAY_ON_MESSAGE);
    expect(FakeSocket.last.events()).not.toContain("screen.event");
    expect(list[0]?.action).toBe("screen script");
    manager.disconnect();
  });

  it("still lets this browser's own values through: they are the session's, not the plant's", async () => {
    const manager = connected();
    live("ui.tab", 1, { private: true });
    replaying(manager);

    const own = manager.write("ui.tab", 2);
    const browser = manager.write("[system]browser.online", true);
    FakeSocket.last.deliver("tag.write", "Write accepted for tag: ui.tab");
    FakeSocket.last.deliver("tag.write", "Write accepted for tag: [system]browser.online");
    await expect(Promise.all([own, browser])).resolves.toBeDefined();
    manager.disconnect();
  });

  it("writes again once live", async () => {
    const manager = connected();
    replaying(manager);
    manager.stopReplay();

    const write = manager.write("plant.pump", 3);
    FakeSocket.last.deliver("tag.write", "Write accepted for tag: plant.pump");
    await expect(write).resolves.toBeUndefined();
    manager.disconnect();
  });
});

describe("replay mode: alarms", () => {
  it("replaces the live alarm list with the replayed one, then follows the replayed events", () => {
    const manager = connected();
    const lists: string[][] = [];
    let list: Alarm[] = [];
    manager.subscribeAlarms(frame => {
      if (frame.event === "alarm.snapshot") list = frame.data.alarms;
      else list = frame.data.state === "normal" ? list.filter(a => a.id !== frame.data.id) : [...list.filter(a => a.id !== frame.data.id), frame.data];
      lists.push(list.map(a => `${a.id}:${a.state}`));
    });
    FakeSocket.last.deliver("alarm.snapshot", { alarms: [alarm({ id: "live", state: "active" })] });
    expect(lists.at(-1)).toEqual(["live:active"]);

    const id = replaying(manager, {}, [alarm({ id: "then", state: "acknowledged" })]);
    expect(lists.at(-1)).toEqual(["then:acknowledged"]);

    // Live alarm frames are not passed on while the past is shown.
    FakeSocket.last.deliver("alarm.active", alarm({ id: "live-2", state: "active" }));
    FakeSocket.last.deliver("alarm.snapshot", { alarms: [] });
    expect(lists.at(-1)).toEqual(["then:acknowledged"]);

    FakeSocket.last.deliver("replay.alarm", { id, kind: "cleared", alarm: alarm({ id: "then", state: "normal" }), at: START + 100 });
    expect(lists.at(-1)).toEqual([]);
    FakeSocket.last.deliver("replay.alarm", { id, kind: "active", alarm: alarm({ id: "later", state: "active" }), at: START + 200 });
    expect(lists.at(-1)).toEqual(["later:active"]);
    manager.disconnect();
  });

  it("asks the gateway for a fresh live snapshot when the replay ends", () => {
    const manager = connected();
    manager.subscribeAlarms(() => {});
    replaying(manager);
    const before = FakeSocket.last.sent.filter(m => m.event === "alarm.subscribe").length;

    manager.stopReplay();

    expect(FakeSocket.last.sent.filter(m => m.event === "alarm.subscribe").length).toBe(before + 1);
    manager.disconnect();
  });

  it("gives a listener that starts during the replay the replayed list without asking the gateway", () => {
    const manager = connected();
    replaying(manager, {}, [alarm({ id: "then" })]);
    const asked = FakeSocket.last.sent.filter(m => m.event === "alarm.subscribe").length;

    const seen: string[] = [];
    manager.subscribeAlarms(frame => { if (frame.event === "alarm.snapshot") seen.push(...frame.data.alarms.map(a => a.id)); });

    expect(seen).toEqual(["then"]);
    expect(FakeSocket.last.sent.filter(m => m.event === "alarm.subscribe").length).toBe(asked);
    manager.disconnect();
  });
});

describe("replay mode: the client", () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    const json = (body: unknown) => () => Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } }));
    fetchMock.mockImplementation(json({ events: [], nextBefore: null }));
    vi.stubGlobal("fetch", fetchMock);
  });

  function client() {
    const c = new ScadexClient("http://gateway");
    c._start();
    FakeSocket.last.onopen?.();
    return c;
  }

  it("refuses to acknowledge, shelve or unshelve an alarm while a replay is on, without calling the gateway", async () => {
    const c = client();
    const blocked: ReplayBlocked[] = [];
    c.onReplayBlocked(item => blocked.push(item));
    c.startReplay({ start: START });

    await expect(c.alarms.acknowledge("a", "o1")).rejects.toThrow(REPLAY_ON_MESSAGE);
    await expect(c.alarms.shelve("a", 60_000)).rejects.toThrow(REPLAY_ON_MESSAGE);
    await expect(c.alarms.unshelve("a")).rejects.toThrow(REPLAY_ON_MESSAGE);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(blocked.map(item => item.action)).toEqual(["acknowledge", "shelve", "unshelve"]);
    c._stop();
  });

  it("acknowledges as usual when live", async () => {
    const c = client();
    await c.alarms.acknowledge("a", "o1");
    expect(fetchMock).toHaveBeenCalledOnce();
    c._stop();
  });

  it("answers 'what is outstanding' from the replay, and keeps history to what had happened by then", async () => {
    const c = client();
    const id = c.startReplay({ start: START });
    FakeSocket.last.deliver("replay.alarm", { id, kind: "snapshot", alarms: [alarm({ id: "then" })] });
    FakeSocket.last.deliver("replay.status", { id, state: "playing", position: START + 4_000, opened: true });

    expect((await c.alarms.active()).map(a => a.id)).toEqual(["then"]);
    expect(fetchMock).not.toHaveBeenCalled();

    await c.alarms.history({ limit: 8 });
    const url = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(Number(url.searchParams.get("to"))).toBeGreaterThanOrEqual(START + 4_000);
    expect(Number(url.searchParams.get("to"))).toBeLessThan(START + 6_000);
    // An earlier end that was asked for is kept.
    await c.alarms.history({ to: START - 1 });
    expect(new URL(String(fetchMock.mock.calls[1]![0])).searchParams.get("to")).toBe(String(START - 1));
    c._stop();
  });
});

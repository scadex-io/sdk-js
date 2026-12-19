import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketManager, applyAlarmFrame, type ReplayMessage, type TagValueMessage } from "./websocket.js";
import type { Alarm } from "../types/index.js";

/** A socket the test drives: it opens, receives and drops when told, and keeps what was sent to it. */
class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  static get last(): FakeSocket { return FakeSocket.instances[FakeSocket.instances.length - 1]!; }
  readyState = 0;
  sent: { event: string; data: Record<string, unknown> }[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor(readonly url: string) { FakeSocket.instances.push(this); }
  send(text: string) { this.sent.push(JSON.parse(text)); }
  close() { this.drop(); }
  open() { this.readyState = 1; this.onopen?.(); }
  drop() { this.readyState = 3; this.onclose?.(); }
  receive(event: string, data?: unknown) { this.onmessage?.({ data: JSON.stringify({ event, data }) }); }
  receiveText(text: string) { this.onmessage?.({ data: text }); }
  framesOf(event: string) { return this.sent.filter(frame => frame.event === event); }
}

/** What a promise has done so far, so a test can say "not yet" as well as "now". */
function track<T>(promise: Promise<T>) {
  const outcome: { state: "pending" | "resolved" | "rejected"; value?: T; reason?: unknown } = { state: "pending" };
  promise.then(
    value => { outcome.state = "resolved"; outcome.value = value; },
    reason => { outcome.state = "rejected"; outcome.reason = reason; },
  );
  return outcome;
}

const last = <T>(items: T[]): T | undefined => items[items.length - 1];
const value = (path: string, v: unknown, over: Partial<TagValueMessage> = {}): TagValueMessage => ({ path, value: v, quality: "Good", timestamp: 1, ...over });

let managers: WebSocketManager[];

beforeEach(() => {
  managers = [];
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
});
afterEach(() => {
  for (const manager of managers) manager.disconnect();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A manager whose socket has opened. */
function connected() {
  const manager = new WebSocketManager();
  managers.push(manager);
  manager.resume();
  FakeSocket.last.open();
  return manager;
}

describe("connecting", () => {
  it.each([
    ["http:", "ws://plant.example:8080/sync"],
    ["https:", "wss://plant.example:8080/sync"],
  ])("opens /sync on the page's own host over %s as %s", (protocol, expected) => {
    vi.stubGlobal("location", { protocol, host: "plant.example:8080" });
    const manager = new WebSocketManager();
    managers.push(manager);

    manager.resume();

    expect(FakeSocket.last.url).toBe(expected);
  });

  it("opens one socket however often it is asked to connect", () => {
    const manager = new WebSocketManager();
    managers.push(manager);

    manager.connect();
    manager.connect();
    manager.resume();

    expect(FakeSocket.instances).toHaveLength(1);
  });

  it("sends nothing until the socket is open, then asks for every tag that was subscribed to meanwhile, once each", () => {
    const manager = new WebSocketManager();
    managers.push(manager);
    manager.resume();
    manager.subscribe("A", () => {});
    manager.subscribe("A", () => {});
    manager.subscribe("B", () => {});
    expect(FakeSocket.last.sent).toEqual([]);

    FakeSocket.last.open();

    expect(FakeSocket.last.framesOf("tag.subscribe").map(frame => frame.data.path)).toEqual(["A", "B"]);
  });

  it("asks again for every tag still wanted when the socket comes back, and for none that were let go", () => {
    vi.useFakeTimers();
    const manager = connected();
    manager.subscribe("keep", () => {});
    manager.subscribe("keep", () => {});
    manager.subscribe("gone", () => {})();
    const first = FakeSocket.last;
    expect(first.framesOf("tag.subscribe").map(frame => frame.data.path)).toEqual(["keep", "gone"]);

    first.drop();
    vi.advanceTimersByTime(3000);
    const second = FakeSocket.last;
    expect(second).not.toBe(first);
    second.open();

    expect(second.framesOf("tag.subscribe").map(frame => frame.data.path)).toEqual(["keep"]);
  });

  it("hands a subscriber who comes back after everyone left the last value it knew, and asks the gateway for the tag again", () => {
    const manager = connected();
    const stop = manager.subscribe("A", () => {});
    FakeSocket.last.receive("tag.value", value("A", 7));
    stop();
    expect(FakeSocket.last.framesOf("tag.unsubscribe")).toHaveLength(1);

    const shown: TagValueMessage[] = [];
    manager.subscribe("A", message => shown.push(message));

    expect(shown).toMatchObject([{ path: "A", value: 7 }]);
    expect(FakeSocket.last.framesOf("tag.subscribe")).toHaveLength(2);
  });
});

describe("reading frames", () => {
  it("delivers each frame of a batch, in order", () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("A", message => seen.push(message.value));
    manager.subscribe("B", message => seen.push(message.value));

    FakeSocket.last.receiveText(JSON.stringify([
      { event: "tag.value", data: value("A", 1) },
      { event: "tag.value", data: value("B", 2) },
      { event: "tag.value", data: value("A", 3) },
    ]));

    expect(seen).toEqual([1, 2, 3]);
  });

  it("goes on after a frame it cannot read, and after frames it does not know", () => {
    const manager = connected();
    const seen: unknown[] = [];
    manager.subscribe("A", message => seen.push(message.value));

    expect(() => {
      FakeSocket.last.receiveText("{not json");
      FakeSocket.last.receiveText("null");
      FakeSocket.last.receive("something.new", { x: 1 });
      FakeSocket.last.receive("tag.value");
      FakeSocket.last.receive("tag.value", null);
      FakeSocket.last.receive("tag.value", value("Unwatched", 9));
    }).not.toThrow();
    FakeSocket.last.receive("tag.value", value("A", 5));

    expect(seen).toEqual([5]);
    expect(manager.getState()).toBe("connected");
  });

  it("gives a tag's value only to the ones listening to that tag", () => {
    const manager = connected();
    const a: unknown[] = [];
    const b: unknown[] = [];
    manager.subscribe("A", message => a.push(message.value));
    manager.subscribe("B", message => b.push(message.value));

    FakeSocket.last.receive("tag.value", value("A", 1));

    expect(a).toEqual([1]);
    expect(b).toEqual([]);
  });

  it("stops delivering to a listener that let go, and keeps delivering to the others on the same tag", () => {
    const manager = connected();
    const first: unknown[] = [];
    const second: unknown[] = [];
    const stopFirst = manager.subscribe("A", message => first.push(message.value));
    manager.subscribe("A", message => second.push(message.value));

    stopFirst();
    FakeSocket.last.receive("tag.value", value("A", 1));

    expect(first).toEqual([]);
    expect(second).toEqual([1]);
    expect(FakeSocket.last.framesOf("tag.unsubscribe")).toHaveLength(0);
  });

  it.each([
    ["names the folders", { parents: ["", "Plant.Area"] }, ["", "Plant.Area"]],
    ["keeps only the names that are text", { parents: ["A", 5, null, "B", { x: 1 }] }, ["A", "B"]],
    ["says everything for a list that is not a list", { parents: "A" }, null],
    ["says everything for no list", {}, null],
    ["says everything for no data", undefined, null],
  ])("tells those watching the tag tree what changed when the gateway %s", (_label, data, expected) => {
    const manager = connected();
    const told: (string[] | null)[] = [];
    manager.onTagsChanged(parents => told.push(parents));

    FakeSocket.last.receive("tags.changed", data);

    expect(told).toEqual([expected]);
  });
});

describe("writing a tag", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  /** A connected manager with a listener on `A.B`, whose last known value is 1. */
  function watching() {
    const manager = connected();
    const shown: TagValueMessage[] = [];
    manager.subscribe("A.B", message => shown.push(message));
    FakeSocket.last.receive("tag.value", value("A.B", 1));
    return { manager, shown, socket: FakeSocket.last };
  }

  it("shows the value at once as pending, and settles when the gateway confirms, then when it reports the value", async () => {
    const { manager, shown, socket } = watching();

    const write = track(manager.write("A.B", 5));

    expect(last(socket.sent)).toEqual({ event: "tag.write", data: { path: "A.B", value: 5 } });
    expect(last(shown)).toMatchObject({ path: "A.B", value: 5, quality: "Good", pending: true });
    expect(manager.isWriting("A.B")).toBe(true);

    socket.receive("tag.write", "Wrote tag: A.B");
    await vi.advanceTimersByTimeAsync(0);
    expect(write.state).toBe("resolved");

    socket.receive("tag.value", value("A.B", 5, { timestamp: 2 }));
    expect(last(shown)).toEqual(value("A.B", 5, { timestamp: 2 }));
    expect(manager.isWriting("A.B")).toBe(false);
  });

  it("fails with the gateway's reason, and shows the value the gateway has again", async () => {
    const { manager, shown, socket } = watching();
    const write = track(manager.write("A.B", 5));

    socket.receive("tag.write.error", { path: "A.B", error: "Access denied" });
    await vi.advanceTimersByTimeAsync(0);

    expect(write.state).toBe("rejected");
    expect(write.reason).toMatchObject({ message: "Access denied" });
    expect(last(shown)).toMatchObject({ value: 1 });
    expect(last(shown)?.pending).toBeUndefined();
    expect(manager.isWriting("A.B")).toBe(false);
  });

  it("takes back the shown value after 2 seconds without the gateway's own, and gives up on the write after 5", async () => {
    const { manager, shown, socket } = watching();
    const write = track(manager.write("A.B", 5));

    await vi.advanceTimersByTimeAsync(1999);
    expect(manager.isWriting("A.B")).toBe(true);
    expect(last(shown)).toMatchObject({ value: 5, pending: true });

    await vi.advanceTimersByTimeAsync(1);
    expect(manager.isWriting("A.B")).toBe(false);
    expect(last(shown)).toMatchObject({ value: 1 });
    expect(write.state).toBe("pending");

    await vi.advanceTimersByTimeAsync(2999);
    expect(write.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(write.state).toBe("rejected");
    expect(write.reason).toMatchObject({ message: "Write timed out" });
    expect(socket.framesOf("tag.write")).toHaveLength(1);
  });

  it("lets a newer write to the same tag take over: the older one is superseded and its clock no longer matters", async () => {
    const { manager, socket } = watching();
    const older = track(manager.write("A.B", 5));
    await vi.advanceTimersByTimeAsync(1500);
    const newer = track(manager.write("A.B", 6));
    await vi.advanceTimersByTimeAsync(0);

    expect(older.state).toBe("rejected");
    expect(older.reason).toMatchObject({ message: "Superseded" });

    // The older write's two seconds are up; the newer one has had 500 ms of its own.
    await vi.advanceTimersByTimeAsync(500);
    expect(manager.isWriting("A.B")).toBe(true);

    socket.receive("tag.write", "Wrote tag: A.B");
    await vi.advanceTimersByTimeAsync(0);
    expect(newer.state).toBe("resolved");

    await vi.advanceTimersByTimeAsync(1500);
    expect(manager.isWriting("A.B")).toBe(false);
  });

  it("does not settle a write for the confirmation of another tag, or one it cannot read", async () => {
    const { manager, socket } = watching();
    const write = track(manager.write("A.B", 5));

    socket.receive("tag.write", "Wrote tag: A.C");
    socket.receive("tag.write", "Wrote it");
    socket.receive("tag.write", 7);
    await vi.advanceTimersByTimeAsync(0);
    expect(write.state).toBe("pending");

    socket.receive("tag.write", "Wrote tag: A.B");
    await vi.advanceTimersByTimeAsync(0);
    expect(write.state).toBe("resolved");
  });

  it("settles one write without touching another tag's", async () => {
    const { manager, socket } = watching();
    const first = track(manager.write("A.B", 5));
    const second = track(manager.write("X.Y", 6));

    socket.receive("tag.write.error", { path: "X.Y", error: "Read only" });
    await vi.advanceTimersByTimeAsync(0);

    expect(first.state).toBe("pending");
    expect(second.state).toBe("rejected");
    expect(manager.isWriting("A.B")).toBe(true);
    expect(manager.isWriting("X.Y")).toBe(false);
  });

  it("leaves no pending value when the gateway reports the tag before it confirms the write", async () => {
    const { manager, shown, socket } = watching();
    track(manager.write("A.B", 5));

    socket.receive("tag.value", value("A.B", 5, { timestamp: 2 }));
    const count = shown.length;
    await vi.advanceTimersByTimeAsync(2500);

    expect(manager.isWriting("A.B")).toBe(false);
    expect(shown).toHaveLength(count);
  });

  it("shows the gateway's last value again, and not the written one, when the connection is lost mid-write", async () => {
    const { manager, shown, socket } = watching();
    const write = track(manager.write("A.B", 5));

    socket.drop();

    expect(manager.isWriting("A.B")).toBe(false);
    expect(last(shown)).toMatchObject({ value: 1 });
    expect(manager.getState()).toBe("disconnected");
    // The write is not left hanging for good: it fails when the time for an answer is up.
    await vi.advanceTimersByTimeAsync(5000);
    expect(write.state).toBe("rejected");
  });

  it("forgets the written value when the last one watching the tag leaves", async () => {
    const manager = connected();
    const stop = manager.subscribe("A.B", () => {});
    const write = track(manager.write("A.B", 5));

    stop();

    expect(manager.isWriting("A.B")).toBe(false);
    await vi.advanceTimersByTimeAsync(5000);
    expect(write.state).toBe("rejected");
  });

  it("refuses to write with no connection, sending nothing and showing nothing", async () => {
    const never = new WebSocketManager();
    managers.push(never);
    const shown: TagValueMessage[] = [];
    never.subscribe("A.B", message => shown.push(message));

    const before = track(never.write("A.B", 5));
    never.resume();
    const connecting = track(never.write("A.B", 5));
    await vi.advanceTimersByTimeAsync(0);

    expect(before.reason).toMatchObject({ message: "WebSocket not connected" });
    expect(connecting.reason).toMatchObject({ message: "WebSocket not connected" });
    expect(FakeSocket.last.framesOf("tag.write")).toEqual([]);
    expect(shown).toEqual([]);
    expect(never.isWriting("A.B")).toBe(false);
  });
});

describe("asking the gateway something that it answers by name", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  it("runs a screen script and resolves with the reply that carries the same request id", async () => {
    const manager = connected();
    const socket = FakeSocket.last;

    const run = track(manager.screenEvent({ screenId: "s1", event: "click", value: 3 }));

    const frame = last(socket.sent)!;
    expect(frame.event).toBe("screen.event");
    expect(frame.data).toMatchObject({ screenId: "s1", event: "click", value: 3 });
    expect(typeof frame.data.requestId).toBe("string");

    socket.receive("screen.event", { requestId: frame.data.requestId, ok: true, directives: [{ toast: { message: "Done" } }], errors: [] });
    await vi.advanceTimersByTimeAsync(0);

    expect(run.state).toBe("resolved");
    expect(run.value).toMatchObject({ ok: true, directives: [{ toast: { message: "Done" } }] });
  });

  it("gives each of several waiting requests its own reply, whatever order they come in", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const first = track(manager.screenEvent({ screenId: "s1", event: "a" }));
    const second = track(manager.screenEvent({ screenId: "s1", event: "b" }));
    const [idOne, idTwo] = socket.framesOf("screen.event").map(f => f.data.requestId);
    expect(idOne).not.toBe(idTwo);

    socket.receive("screen.event", { requestId: idTwo, ok: true, directives: [], errors: ["second"] });
    await vi.advanceTimersByTimeAsync(0);
    expect(first.state).toBe("pending");
    expect(second.value).toMatchObject({ errors: ["second"] });

    socket.receive("screen.event", { requestId: idOne, ok: false, directives: [], errors: ["first"] });
    await vi.advanceTimersByTimeAsync(0);
    expect(first.value).toMatchObject({ ok: false, errors: ["first"] });
  });

  it("does not take another request's reply, one for another event, or one without an id, for its answer", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const run = track(manager.screenEvent({ screenId: "s1", event: "click" }));
    const id = socket.framesOf("screen.event")[0]!.data.requestId;

    socket.receive("screen.event", { requestId: "someone-else", ok: true });
    socket.receive("screen.event", { ok: true });
    socket.receive("screen.event", { requestId: 12 });
    socket.receive("other.event", { requestId: id, ok: true });
    await vi.advanceTimersByTimeAsync(0);

    expect(run.state).toBe("pending");
  });

  it("gives up after ten seconds, naming the event, and a late reply does nothing", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const run = track(manager.screenEvent({ screenId: "s1", event: "click" }));
    const id = socket.framesOf("screen.event")[0]!.data.requestId;

    await vi.advanceTimersByTimeAsync(9999);
    expect(run.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(run.state).toBe("rejected");
    expect(run.reason).toMatchObject({ message: "screen.event timed out" });

    expect(() => socket.receive("screen.event", { requestId: id, ok: true })).not.toThrow();
  });

  it("takes the time a caller allows", async () => {
    const manager = connected();
    const request = track(manager.request("custom.event", { a: 1 }, 250));

    await vi.advanceTimersByTimeAsync(249);
    expect(request.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);
    expect(request.reason).toMatchObject({ message: "custom.event timed out" });
  });

  it("refuses with no connection, and sends nothing", async () => {
    const manager = new WebSocketManager();
    managers.push(manager);

    const run = track(manager.screenEvent({ screenId: "s1", event: "click" }));
    await vi.advanceTimersByTimeAsync(0);

    expect(run.reason).toMatchObject({ message: "WebSocket not connected" });
    expect(FakeSocket.instances).toEqual([]);
  });
});

describe("reading recorded values", () => {
  beforeEach(() => { vi.useFakeTimers(); });

  const reading = (path: string, start: number, end: number, over: Partial<ReplayMessage> = {}): ReplayMessage =>
    ({ path, start, end, points: [], preBoundary: null, samples: 0, ...over });

  it("asks for a range, and resolves with the gateway's answer for it", async () => {
    const manager = connected();
    const socket = FakeSocket.last;

    const read = track(manager.replay("A.B", 100, 200, 50));

    expect(last(socket.sent)).toEqual({ event: "tag.replay", data: { path: "A.B", start: 100, end: 200, maxPoints: 50 } });
    socket.receive("tag.replay", reading("A.B", 100, 200, { samples: 2, points: [{ timestamp: 150, value: 1, quality: "Good" }] }));
    await vi.advanceTimersByTimeAsync(0);

    expect(read.value).toMatchObject({ path: "A.B", samples: 2 });
  });

  it("asks for up to 1000 points unless told otherwise", () => {
    const manager = connected();

    void manager.replay("A.B", 1, 2);

    expect(last(FakeSocket.last.sent)!.data.maxPoints).toBe(1000);
  });

  it("asks the gateway once when the same read is wanted twice at the same time, and hands both the one answer", async () => {
    const manager = connected();
    const socket = FakeSocket.last;

    const one = manager.replay("A.B", 1, 2, 100);
    const two = manager.replay("A.B", 1, 2, 100);

    expect(two).toBe(one);
    expect(socket.framesOf("tag.replay")).toHaveLength(1);
    socket.receive("tag.replay", reading("A.B", 1, 2));
    await expect(one).resolves.toMatchObject({ path: "A.B" });

    // Once answered, the same read is a new question.
    void manager.replay("A.B", 1, 2, 100);
    expect(socket.framesOf("tag.replay")).toHaveLength(2);
  });

  it("keeps reads of other ranges or other tags apart", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const a = track(manager.replay("A", 1, 2));
    const otherRange = track(manager.replay("A", 1, 3));
    const otherTag = track(manager.replay("B", 1, 2));

    socket.receive("tag.replay", reading("A", 1, 3));
    await vi.advanceTimersByTimeAsync(0);

    expect([a.state, otherRange.state, otherTag.state]).toEqual(["pending", "resolved", "pending"]);
  });

  it("fails one read, and only that one, when the gateway says why it could not", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const failing = track(manager.replay("A", 1, 2));
    const fine = track(manager.replay("B", 1, 2));

    socket.receive("tag.replay.error", { path: "A", start: 1, end: 2, error: "No history for this tag" });
    await vi.advanceTimersByTimeAsync(0);

    expect(failing.reason).toMatchObject({ message: "No history for this tag" });
    expect(fine.state).toBe("pending");
  });

  it("gives up after 30 seconds without an answer, so a stopped history module cannot hold a chart for ever", async () => {
    const manager = connected();
    const read = track(manager.replay("A", 1, 2));

    await vi.advanceTimersByTimeAsync(29_999);
    expect(read.state).toBe("pending");
    await vi.advanceTimersByTimeAsync(1);

    expect(read.reason).toMatchObject({ message: "Replay timed out" });
  });

  // The gateway's answer does not say how it was asked (the number of points, or a chart). It answers one socket's reads in the
  // order it was asked, which is what tells the reads of one range apart.
  it("hands each of two different reads of one range its own answer", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const chart = track(manager.replay("A", 1, 2, 290, { resolution: "chart" }));
    const exact = track(manager.replay("A", 1, 2, 1000));

    socket.receive("tag.replay", reading("A", 1, 2, { samples: 290 }));
    await vi.advanceTimersByTimeAsync(0);

    expect([chart.state, exact.state]).toEqual(["resolved", "pending"]);
    socket.receive("tag.replay", reading("A", 1, 2, { samples: 1000 }));
    await vi.advanceTimersByTimeAsync(0);
    expect([chart.value?.samples, exact.value?.samples]).toEqual([290, 1000]);
  });

  it("gives a refusal to the read that was asked first, and the next answer to the one after it", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const chart = track(manager.replay("A", 1, 2, 290, { resolution: "chart" }));
    const exact = track(manager.replay("A", 1, 2, 1000));

    socket.receive("tag.replay.error", { path: "A", start: 1, end: 2, error: "No history for this tag" });
    socket.receive("tag.replay", reading("A", 1, 2, { samples: 7 }));
    await vi.advanceTimersByTimeAsync(0);

    expect(chart.reason).toMatchObject({ message: "No history for this tag" });
    expect(exact.value?.samples).toBe(7);
  });

  it("does not give an answer that comes too late to a read asked after it", async () => {
    const manager = connected();
    const socket = FakeSocket.last;
    const slow = track(manager.replay("A", 1, 2, 290, { resolution: "chart" }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(slow.reason).toMatchObject({ message: "Replay timed out" });

    // The same read again is a new question, and the first one's answer is still on its way.
    const again = track(manager.replay("A", 1, 2, 290, { resolution: "chart" }));
    expect(socket.framesOf("tag.replay")).toHaveLength(2);
    socket.receive("tag.replay", reading("A", 1, 2, { samples: 1 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(again.state).toBe("pending");

    socket.receive("tag.replay", reading("A", 1, 2, { samples: 2 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(again.value?.samples).toBe(2);
  });

  it("does not wait on a new socket for an answer to something the old one was asked, or was never sent", async () => {
    const manager = connected();
    const lost = track(manager.replay("A", 1, 2, 290));
    FakeSocket.last.drop();
    const unsent = track(manager.replay("A", 1, 2, 500));
    await vi.advanceTimersByTimeAsync(3_000);
    FakeSocket.last.open();

    const fresh = track(manager.replay("A", 1, 2, 290));
    expect(FakeSocket.last.framesOf("tag.replay")).toHaveLength(1);
    FakeSocket.last.receive("tag.replay", reading("A", 1, 2, { samples: 3 }));
    await vi.advanceTimersByTimeAsync(0);

    expect(fresh.value?.samples).toBe(3);
    expect([lost.state, unsent.state]).toEqual(["pending", "pending"]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect([lost.state, unsent.state]).toEqual(["rejected", "rejected"]);
  });
});

describe("keeping a list of alarms", () => {
  const alarm = (id: string, over: Partial<Alarm> = {}) => ({ id, severity: 500, state: "active", activatedAt: 1, ...over }) as Alarm;
  const order = (alarms: Alarm[]) => alarms.map(a => a.id);

  it("puts the most severe first, and among equals the one that went off most recently", () => {
    const list = applyAlarmFrame([], {
      event: "alarm.snapshot",
      data: { alarms: [alarm("old", { activatedAt: 10 }), alarm("new", { activatedAt: 30 }), alarm("mid", { activatedAt: 20 }), alarm("worse", { severity: 900, activatedAt: 1 })] },
    });

    expect(order(list)).toEqual(["worse", "new", "mid", "old"]);
  });

  it("puts an alarm that never went off after those that did, when they are equally severe", () => {
    const list = applyAlarmFrame([], {
      event: "alarm.snapshot",
      data: { alarms: [alarm("never", { activatedAt: null }), alarm("went", { activatedAt: 5 })] },
    });

    expect(order(list)).toEqual(["went", "never"]);
  });

  it("does not change the list it was given", () => {
    const before = [alarm("a")];

    applyAlarmFrame(before, { event: "alarm.active", data: alarm("b") });
    applyAlarmFrame(before, { event: "alarm.removed", data: alarm("a", { state: "normal" }) });

    expect(order(before)).toEqual(["a"]);
  });

  it("replaces an alarm that is already listed rather than listing it twice", () => {
    const list = applyAlarmFrame([alarm("a", { value: 1 })], { event: "alarm.updated", data: alarm("a", { value: 2 }) } as never);

    expect(list).toHaveLength(1);
    expect(list[0]!.value).toBe(2);
  });
});

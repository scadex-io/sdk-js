// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "../../test-support/render-hook.js";
import { createElement, type ReactNode } from "react";
import { useAlarms } from "./useAlarms.js";
import { ScadexContext } from "./ScadexContext.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { Alarm, AlarmFrame } from "../types/index.js";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const alarm = (over: Partial<Alarm> = {}): Alarm => ({
  id: "a1", tagId: "t1", tagPath: "[P]Tank.Level", name: "High", severity: 500, condition: "greater", setpoint: 10, deadband: 0, onDelayMs: 0,
  enabled: true, state: "active", occurrenceId: "o1", pendingSince: null, activatedAt: 1, acknowledgedAt: null, acknowledgedBy: null,
  acknowledgedByName: null, clearedAt: null, value: 11, quality: "Good", valueTimestamp: 1, stale: false, ...over,
});
const snapshot = (...alarms: Alarm[]): AlarmFrame => ({ event: "alarm.snapshot", data: { alarms } });

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A client whose alarm read is `active`, and whose live frames the test sends. */
function fakeClient(active: () => Promise<Alarm[]> = () => Promise.resolve([])) {
  const handlers: ((frame: AlarmFrame) => void)[] = [];
  const unsubscribe = vi.fn();
  const read = vi.fn(active);
  const acknowledge = vi.fn(async (_id: string, _occurrenceId?: string | null) => alarm());
  const subscribeAlarms = vi.fn((handler: (frame: AlarmFrame) => void) => { handlers.push(handler); return unsubscribe; });
  return {
    client: { subscribeAlarms, alarms: { active: read, acknowledge } } as unknown as ScadexClient,
    subscribeAlarms, read, acknowledge, unsubscribe,
    push: (frame: AlarmFrame) => act(() => { handlers[handlers.length - 1]!(frame); }),
  };
}

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const ids = (alarms: Alarm[]) => alarms.map(a => a.id);

describe("useAlarms", () => {
  it("is not loaded, with no alarms, until the gateway has answered", async () => {
    const answer = deferred<Alarm[]>();
    const fake = fakeClient(() => answer.promise);

    const { result } = renderHook(() => useAlarms({ client: fake.client }));
    expect(result.current).toMatchObject({ alarms: [], loaded: false, error: null, activeCount: 0, unacknowledgedCount: 0 });

    await act(async () => { answer.resolve([alarm({ id: "x" })]); await answer.promise; });

    expect(ids(result.current.alarms)).toEqual(["x"]);
    expect(result.current.loaded).toBe(true);
  });

  it("takes the live snapshot as the list, most severe first, and counts from it", async () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useAlarms({ client: fake.client }));
    await flush();

    fake.push(snapshot(
      alarm({ id: "low", severity: 100 }),
      alarm({ id: "high", severity: 900 }),
      alarm({ id: "cleared", severity: 300, state: "cleared" }),
      alarm({ id: "acked", severity: 200, state: "acknowledged" }),
    ));

    expect(ids(result.current.alarms)).toEqual(["high", "cleared", "acked", "low"]);
    // What is true now, acknowledged or not; and what nobody has looked at yet, cleared or not.
    expect(result.current.activeCount).toBe(3);
    expect(result.current.unacknowledgedCount).toBe(3);
  });

  it("keeps the list live as frames arrive", async () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useAlarms({ client: fake.client }));
    fake.push(snapshot());

    fake.push({ event: "alarm.active", data: alarm({ id: "a", severity: 100 }) });
    fake.push({ event: "alarm.active", data: alarm({ id: "b", severity: 800 }) });
    expect(ids(result.current.alarms)).toEqual(["b", "a"]);

    fake.push({ event: "alarm.acknowledged", data: alarm({ id: "b", severity: 800, state: "acknowledged" }) });
    expect(result.current.activeCount).toBe(2);
    expect(result.current.unacknowledgedCount).toBe(1);

    fake.push({ event: "alarm.removed", data: alarm({ id: "a", state: "normal" }) });
    expect(ids(result.current.alarms)).toEqual(["b"]);
  });

  it("lists a shelved alarm but does not count it", async () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useAlarms({ client: fake.client }));
    await flush();

    fake.push(snapshot(alarm({ id: "silenced", shelvedUntil: Date.now() + 60_000 }), alarm({ id: "expired", shelvedUntil: Date.now() - 1 })));

    expect(ids(result.current.alarms).sort()).toEqual(["expired", "silenced"]);
    expect(result.current.activeCount).toBe(1);
    expect(result.current.unacknowledgedCount).toBe(1);
  });

  it("is not told otherwise by a read that was slower than the socket's snapshot", async () => {
    const slow = deferred<Alarm[]>();
    const fake = fakeClient(() => slow.promise);
    const { result } = renderHook(() => useAlarms({ client: fake.client }));

    fake.push(snapshot(alarm({ id: "live" })));
    await act(async () => { slow.resolve([alarm({ id: "stale" })]); await slow.promise; });

    expect(ids(result.current.alarms)).toEqual(["live"]);
  });

  it("reports a failed read, and clears it when the socket's snapshot gets through", async () => {
    const answer = deferred<Alarm[]>();
    const fake = fakeClient(() => answer.promise);
    const { result } = renderHook(() => useAlarms({ client: fake.client }));

    await act(async () => { answer.reject(new Error("HTTP 503: Down")); await answer.promise.catch(() => undefined); });
    expect(result.current).toMatchObject({ loaded: false, alarms: [] });
    expect(result.current.error).toMatchObject({ message: "HTTP 503: Down" });

    fake.push(snapshot(alarm({ id: "x" })));
    expect(result.current).toMatchObject({ loaded: true, error: null });
  });

  it("does not report a failed read once the socket has answered", async () => {
    const answer = deferred<Alarm[]>();
    const fake = fakeClient(() => answer.promise);
    const { result } = renderHook(() => useAlarms({ client: fake.client }));
    fake.push(snapshot(alarm({ id: "x" })));

    await act(async () => { answer.reject(new Error("HTTP 503: Down")); await answer.promise.catch(() => undefined); });

    expect(result.current.error).toBeNull();
    expect(result.current.loaded).toBe(true);
  });

  it("reads the list again every 30 seconds, since a slow socket loses frames, and tries again after a failure", async () => {
    const reads = [
      () => Promise.resolve([alarm({ id: "first" })]),
      () => Promise.resolve([alarm({ id: "second" })]),
      () => Promise.reject(new Error("blip")),
      () => Promise.resolve([alarm({ id: "fourth" })]),
    ];
    let n = 0;
    const fake = fakeClient(() => reads[n++]!());
    const { result } = renderHook(() => useAlarms({ client: fake.client }));
    await flush();
    expect(ids(result.current.alarms)).toEqual(["first"]);

    await act(async () => { await vi.advanceTimersByTimeAsync(29_999); });
    expect(fake.read).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(ids(result.current.alarms)).toEqual(["second"]);

    // A failed read on a tick says nothing and keeps what is shown.
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(ids(result.current.alarms)).toEqual(["second"]);
    expect(result.current.error).toBeNull();

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(ids(result.current.alarms)).toEqual(["fourth"]);
  });

  it("acknowledges the occurrence that is on show", async () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useAlarms({ client: fake.client }));

    await act(async () => { await result.current.acknowledge(alarm({ id: "a9", occurrenceId: "o7" })); });

    expect(fake.acknowledge).toHaveBeenCalledWith("a9", "o7");
  });

  it("lets go of the socket and stops reading when it unmounts, and ignores an answer that comes late", async () => {
    const slow = deferred<Alarm[]>();
    const fake = fakeClient(() => slow.promise);
    const { unmount } = renderHook(() => useAlarms({ client: fake.client }));

    unmount();
    expect(fake.unsubscribe).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000); });
    expect(fake.read).toHaveBeenCalledTimes(1);
    await act(async () => { slow.resolve([alarm()]); await slow.promise; });
  });

  it("starts over with a new client", async () => {
    const one = fakeClient(() => Promise.resolve([alarm({ id: "one" })]));
    const two = fakeClient(() => Promise.resolve([alarm({ id: "two" })]));
    const { result, rerender } = renderHook(({ client }: { client: ScadexClient }) => useAlarms({ client }), { initialProps: { client: one.client } });
    await flush();
    expect(ids(result.current.alarms)).toEqual(["one"]);

    rerender({ client: two.client });
    await flush();

    expect(one.unsubscribe).toHaveBeenCalledTimes(1);
    expect(ids(result.current.alarms)).toEqual(["two"]);
  });

  it("uses the provider's client when none is passed in", async () => {
    const fake = fakeClient(() => Promise.resolve([alarm({ id: "p" })]));
    const wrapper = ({ children }: { children: ReactNode }) => createElement(ScadexContext.Provider, { value: { client: fake.client, connectionState: "connected" } }, children);

    const { result } = renderHook(() => useAlarms(), { wrapper });
    await flush();

    expect(ids(result.current.alarms)).toEqual(["p"]);
  });

  it("says what is missing when it has no client", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useAlarms())).toThrow("useAlarms: no client available");
  });
});

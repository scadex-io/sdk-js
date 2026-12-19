// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement, useEffect, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { useTag, type UseTagResult } from "./useTag.js";
import { useTagValues } from "./useTagValues.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { TagValueMessage, WsState } from "../client/websocket.js";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
function render(element: ReactElement) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(element));
  return () => act(() => root.unmount());
}

/** A client with a connection the test can drop and bring back, which remembers the last value as the real one does. */
function fakeClient() {
  let state: WsState = "connected";
  let last: TagValueMessage | undefined;
  const handlers = new Set<(m: TagValueMessage) => void>();
  const watchers = new Set<(s: WsState) => void>();
  const client = {
    getConnectionState: () => state,
    onConnectionStateChange: (fn: (s: WsState) => void) => { watchers.add(fn); return () => watchers.delete(fn); },
    subscribe: (_path: string, handler: (m: TagValueMessage) => void) => { handlers.add(handler); if (last) handler(last); return () => handlers.delete(handler); },
    write: () => Promise.resolve(),
  } as unknown as ScadexClient;
  return {
    client, watchers, handlers,
    send: (value: unknown, quality = "Good") => act(() => { last = { path: "A", value, quality, timestamp: 1 }; for (const h of handlers) h(last); }),
    move: (next: WsState) => act(() => { state = next; for (const w of watchers) w(next); }),
  };
}

function Probe({ client, onResult }: { client: ScadexClient; onResult: (r: UseTagResult<number>) => void }) {
  const tag = useTag<number>("A", { client });
  useEffect(() => onResult(tag));
  return null;
}

describe("a tag while the connection is down", () => {
  it("stops being good the moment the connection drops, keeps the value, and says why", () => {
    const fake = fakeClient();
    let now!: UseTagResult<number>;
    render(createElement(Probe, { client: fake.client, onResult: r => { now = r; } }));
    fake.send(42);
    expect([now.good, now.stale, now.value]).toEqual([true, false, 42]);

    fake.move("disconnected");

    expect([now.good, now.stale, now.value, now.quality]).toEqual([false, true, 42, "Bad"]);
    expect(now.qualityDetail).toMatch(/No connection/);
  });

  it("stays stale until the gateway sends something, not merely because the socket is back", () => {
    const fake = fakeClient();
    let now!: UseTagResult<number>;
    render(createElement(Probe, { client: fake.client, onResult: r => { now = r; } }));
    fake.send(42);
    fake.move("disconnected");
    fake.move("connecting");
    fake.move("connected");
    expect(now.stale).toBe(true);

    fake.send(43);

    expect([now.good, now.stale, now.value]).toEqual([true, false, 43]);
  });

  it("is stale from the start for a component that appears while the connection is down", () => {
    const fake = fakeClient();
    render(createElement(Probe, { client: fake.client, onResult: () => {} }));
    fake.send(42);
    fake.move("disconnected");
    let late!: UseTagResult<number>;

    render(createElement(Probe, { client: fake.client, onResult: r => { late = r; } }));

    expect([late.good, late.stale, late.value]).toEqual([false, true, 42]);
  });

  it("lets go of the connection watcher when it unmounts", () => {
    const fake = fakeClient();
    const unmount = render(createElement(Probe, { client: fake.client, onResult: () => {} }));
    unmount();
    expect([fake.watchers.size, fake.handlers.size]).toEqual([0, 0]);
  });

  it("does the same for useTagValues", () => {
    const fake = fakeClient();
    let values: Record<string, TagValueMessage> = {};
    function Many() {
      const read = useTagValues(["A"], { client: fake.client });
      useEffect(() => { values = read; });
      return null;
    }
    render(createElement(Many));
    fake.send(7);

    fake.move("disconnected");

    expect(values.A).toMatchObject({ value: 7, quality: "Bad", stale: true });
  });
});

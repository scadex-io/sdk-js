// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { act, createElement, useEffect, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { useTag, type UseTagResult } from "./useTag.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { TagValueMessage } from "../client/websocket.js";

// Rendered with this package's own React and react-dom, so the hook and the renderer share one React.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
function render(element: ReactElement) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(element));
  return { rerender: (next: ReactElement) => act(() => root.render(next)), unmount: () => act(() => root.unmount()) };
}

/** A client that records subscriptions and lets the test deliver values. */
function fakeClient() {
  const handlers = new Map<string, Set<(m: TagValueMessage) => void>>();
  const subscribe = vi.fn((path: string, handler: (m: TagValueMessage) => void) => {
    if (!handlers.has(path)) handlers.set(path, new Set());
    handlers.get(path)!.add(handler);
    return () => { handlers.get(path)!.delete(handler); unsubscribed.push(path); };
  });
  const unsubscribed: string[] = [];
  const write = vi.fn((_path: string, _value: unknown) => Promise.resolve());
  const send = (path: string, value: unknown, quality = "Good") =>
    act(() => { for (const h of handlers.get(path) ?? []) h({ path, value, quality, timestamp: 1 }); });
  return { client: { subscribe, write } as unknown as ScadexClient, subscribe, write, send, unsubscribed, handlers };
}

function Probe({ path, client, onResult }: { path: string | null; client: ScadexClient; onResult: (r: UseTagResult<number>) => void }) {
  const tag = useTag<number>(path, { client });
  useEffect(() => onResult(tag));
  return null;
}

describe("useTag", () => {
  it("subscribes while mounted, reports the value and its quality, and unsubscribes on unmount", () => {
    const fake = fakeClient();
    let last: UseTagResult<number> | undefined;
    const { unmount } = render(createElement(Probe, { path: "Oven.Temp", client: fake.client, onResult: r => { last = r; } }));
    expect(fake.subscribe).toHaveBeenCalledTimes(1);
    expect(last!.loading).toBe(true);

    fake.send("Oven.Temp", 182.5);
    expect(last!.value).toBe(182.5);
    expect(last!.good).toBe(true);
    expect(last!.loading).toBe(false);

    fake.send("Oven.Temp", 0, "Bad");
    expect(last!.good).toBe(false);
    expect(last!.quality).toBe("Bad");

    unmount();
    expect(fake.unsubscribed).toEqual(["Oven.Temp"]);
  });

  it("moves its subscription when the path changes, and holds none for null", () => {
    const fake = fakeClient();
    let last: UseTagResult<number> | undefined;
    const onResult = (r: UseTagResult<number>) => { last = r; };
    const { rerender } = render(createElement(Probe, { path: "A", client: fake.client, onResult }));
    fake.send("A", 1);
    rerender(createElement(Probe, { path: "B", client: fake.client, onResult }));
    expect(fake.unsubscribed).toEqual(["A"]);
    expect(last!.value).toBeUndefined();
    rerender(createElement(Probe, { path: null, client: fake.client, onResult }));
    expect(fake.unsubscribed).toEqual(["A", "B"]);
    expect(fake.subscribe).toHaveBeenCalledTimes(2);
    expect(last!.loading).toBe(false);
  });

  it("writes through the client to its own path", async () => {
    const fake = fakeClient();
    let last: UseTagResult<number> | undefined;
    render(createElement(Probe, { path: "Oven.Setpoint", client: fake.client, onResult: r => { last = r; } }));
    await last!.write(190);
    expect(fake.write).toHaveBeenCalledWith("Oven.Setpoint", 190);
  });
});

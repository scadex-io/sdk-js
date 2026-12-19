// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "../../test-support/render-hook.js";
import { createElement, type ReactNode } from "react";
import { useTagValues } from "./useTagValues.js";
import { ScadexContext } from "./ScadexContext.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { TagValueMessage } from "../client/websocket.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const message = (path: string, value: unknown, quality = "Good"): TagValueMessage => ({ path, value, quality, timestamp: 1 });

/** A client that keeps who is subscribed to what, and lets the test send a tag's value to its subscribers. */
function fakeClient() {
  const handlers = new Map<string, Set<(m: TagValueMessage) => void>>();
  const subscribe = vi.fn((path: string, handler: (m: TagValueMessage) => void) => {
    if (!handlers.has(path)) handlers.set(path, new Set());
    handlers.get(path)!.add(handler);
    return () => { handlers.get(path)!.delete(handler); };
  });
  return {
    client: { subscribe } as unknown as ScadexClient,
    subscribe,
    /** Paths with a subscriber now. */
    active: () => [...handlers].filter(([, set]) => set.size > 0).map(([path]) => path).sort(),
    send: (path: string, value: unknown, quality?: string) => act(() => { for (const h of handlers.get(path) ?? []) h(message(path, value, quality)); }),
  };
}

describe("useTagValues", () => {
  it("is empty until a value arrives, then holds the latest message of each tag by its path", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useTagValues(["A", "B"], { client: fake.client }));
    expect(result.current).toEqual({});

    fake.send("A", 1);
    fake.send("B", "on");
    fake.send("A", 2, "Bad");

    expect(result.current).toEqual({ A: message("A", 2, "Bad"), B: message("B", "on") });
  });

  it("subscribes to each tag once, however often a path is repeated", () => {
    const fake = fakeClient();

    renderHook(() => useTagValues(["A", "A", "B", "A"], { client: fake.client }));

    expect(fake.subscribe.mock.calls.map(call => call[0]).sort()).toEqual(["A", "B"]);
  });

  it("subscribes to nothing for no paths", () => {
    const fake = fakeClient();

    const { result } = renderHook(() => useTagValues([], { client: fake.client }));

    expect(fake.subscribe).not.toHaveBeenCalled();
    expect(result.current).toEqual({});
  });

  it("does not subscribe again when a new array holds the same paths", () => {
    const fake = fakeClient();
    const { rerender } = renderHook(({ paths }: { paths: string[] }) => useTagValues(paths, { client: fake.client }), { initialProps: { paths: ["A", "B"] } });

    rerender({ paths: ["A", "B"] });
    rerender({ paths: ["A", "B"] });

    expect(fake.subscribe).toHaveBeenCalledTimes(2);
  });

  it("follows the paths it is given: subscribed to the new ones, let go of those that left", () => {
    const fake = fakeClient();
    const { rerender, result } = renderHook(({ paths }: { paths: string[] }) => useTagValues(paths, { client: fake.client }), { initialProps: { paths: ["A"] } });
    expect(fake.active()).toEqual(["A"]);

    rerender({ paths: ["A", "B"] });
    expect(fake.active()).toEqual(["A", "B"]);
    fake.send("B", 5);
    expect(result.current.B).toMatchObject({ value: 5 });

    rerender({ paths: ["B"] });
    expect(fake.active()).toEqual(["B"]);
  });

  it("follows a path that was swapped for another, though there are as many paths as before", () => {
    const fake = fakeClient();
    const { rerender, result } = renderHook(({ paths }: { paths: string[] }) => useTagValues(paths, { client: fake.client }), { initialProps: { paths: ["A", "B"] } });

    rerender({ paths: ["A", "C"] });
    expect(fake.active()).toEqual(["A", "C"]);
    fake.send("C", 3);

    expect(result.current.C).toMatchObject({ value: 3 });
  });

  it("lets go of everything when it unmounts, and receives nothing after", () => {
    const fake = fakeClient();
    const { unmount, result } = renderHook(() => useTagValues(["A", "B"], { client: fake.client }));

    unmount();

    expect(fake.active()).toEqual([]);
    fake.send("A", 1);
    expect(result.current).toEqual({});
  });

  it("moves to a new client: left the old, subscribed on the new", () => {
    const one = fakeClient();
    const two = fakeClient();
    const { rerender } = renderHook(({ client }: { client: ScadexClient }) => useTagValues(["A"], { client }), { initialProps: { client: one.client } });

    rerender({ client: two.client });

    expect(one.active()).toEqual([]);
    expect(two.active()).toEqual(["A"]);
  });

  it("uses the provider's client when none is passed in", () => {
    const fake = fakeClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(ScadexContext.Provider, { value: { client: fake.client, connectionState: "connected" } }, children);

    const { result } = renderHook(() => useTagValues(["A"]), { wrapper });
    fake.send("A", 3);

    expect(result.current.A).toMatchObject({ value: 3 });
  });

  it("says what is missing when it has no client", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useTagValues(["A"]))).toThrow("useTagValues: no client available");
  });
});

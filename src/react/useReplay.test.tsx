// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "../../test-support/render-hook.js";
import { createElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { useReplay, useReplaySelector } from "./useReplay.js";
import { ScadexContext } from "./ScadexContext.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { ReplayModeState } from "../client/websocket.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const replay = (over: Partial<ReplayModeState> = {}): ReplayModeState => ({
  id: "r1", start: 1000, end: null, phase: "playing", position: 1000, reportedAt: 0, sent: 0, message: null, warning: null, ...over,
});

/** A client that holds the replay mode, and tells whoever listens when the test changes it. */
function fakeClient() {
  let state: ReplayModeState | null = null;
  const handlers = new Set<(state: ReplayModeState | null) => void>();
  const client = {
    getReplay: () => state,
    onReplayChange: vi.fn((handler: (state: ReplayModeState | null) => void) => { handlers.add(handler); return () => { handlers.delete(handler); }; }),
  };
  return {
    client: client as unknown as ScadexClient,
    set: (next: ReplayModeState | null) => act(() => { state = next; handlers.forEach(handler => handler(next)); }),
    listeners: () => handlers.size,
  };
}

describe("useReplay", () => {
  it("is null while the dashboard is live, the replay's state while one is on, and null again after", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useReplay({ client: fake.client }));
    expect(result.current).toBeNull();

    fake.set(replay({ phase: "starting" }));
    expect(result.current).toMatchObject({ id: "r1", phase: "starting" });

    fake.set(replay({ position: 5000 }));
    expect(result.current).toMatchObject({ phase: "playing", position: 5000 });

    fake.set(null);
    expect(result.current).toBeNull();
  });

  it("starts out showing a replay that is already on", () => {
    const fake = fakeClient();
    fake.set(replay({ id: "already" }));

    const { result } = renderHook(() => useReplay({ client: fake.client }));

    expect(result.current).toMatchObject({ id: "already" });
  });

  it("stops listening when it unmounts", () => {
    const fake = fakeClient();
    const { unmount } = renderHook(() => useReplay({ client: fake.client }));
    expect(fake.listeners()).toBe(1);

    unmount();

    expect(fake.listeners()).toBe(0);
  });

  it("uses the provider's client when none is passed in", () => {
    const fake = fakeClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(ScadexContext.Provider, { value: { client: fake.client, connectionState: "connected" } }, children);
    const { result } = renderHook(() => useReplay(), { wrapper });

    fake.set(replay());

    expect(result.current).toMatchObject({ id: "r1" });
  });

  it("says what is missing when it has no client", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useReplay())).toThrow("useReplay: no client available");
  });
});

describe("useReplaySelector", () => {
  it("gives the one thing it was asked for", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useReplaySelector(state => state?.phase ?? "live", { client: fake.client }));
    expect(result.current).toBe("live");

    fake.set(replay({ phase: "paused" }));

    expect(result.current).toBe("paused");
  });

  it("does not render again for each report of the position, only when what it selected changes", () => {
    const fake = fakeClient();
    let renders = 0;
    const { result } = renderHook(() => { renders++; return useReplaySelector(state => state !== null, { client: fake.client }); });
    expect(result.current).toBe(false);

    fake.set(replay({ position: 1000 }));
    expect(result.current).toBe(true);
    const afterEntering = renders;

    fake.set(replay({ position: 2000 }));
    fake.set(replay({ position: 3000 }));
    fake.set(replay({ position: 4000, phase: "paused" }));
    expect(renders).toBe(afterEntering);

    fake.set(null);
    expect(result.current).toBe(false);
    expect(renders).toBeGreaterThan(afterEntering);
  });

  it("renders again for a new replay when it selects the replay's id", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useReplaySelector(state => state?.id ?? null, { client: fake.client }));

    fake.set(replay({ id: "one" }));
    expect(result.current).toBe("one");
    fake.set(replay({ id: "two" }));
    expect(result.current).toBe("two");
  });

  it("says what is missing when it has no client", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useReplaySelector(state => state))).toThrow("useReplaySelector: no client available");
  });
});

describe("on the server", () => {
  it("is live: there is no replay to follow before a page has a socket", () => {
    const fake = fakeClient();
    fake.set(replay());
    const Show = () => createElement("span", null, `${String(useReplay({ client: fake.client }))}/${String(useReplaySelector(state => state?.id ?? "none", { client: fake.client }))}`);

    expect(renderToString(createElement(Show))).toContain("null/none");
  });
});

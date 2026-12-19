// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "../../test-support/render-hook.js";
import { createElement, type ReactNode } from "react";
import { ScadexProvider, useClient } from "./ScadexContext.js";
import { WsProvider, useWs } from "./WsContext.js";
import { ScadexClient } from "../client/scadex-client.js";
import { WebSocketManager, type WsState } from "../client/websocket.js";

class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  static get last(): FakeSocket { return FakeSocket.instances[FakeSocket.instances.length - 1]!; }
  readyState = 0;
  closed = false;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor(readonly url: string) { FakeSocket.instances.push(this); }
  send() {}
  close() { this.closed = true; this.readyState = 3; this.onclose?.(); }
  open() { this.readyState = 1; this.onopen?.(); }
  drop() { this.readyState = 3; this.onclose?.(); }
}

beforeEach(() => {
  FakeSocket.instances = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A client that only keeps the provider's bookkeeping: what it was told, and the listeners it was given. */
function fakeClient(initial: WsState = "disconnected") {
  const listeners = new Set<(state: WsState) => void>();
  const log: string[] = [];
  const client = {
    getConnectionState: () => initial,
    onConnectionStateChange: vi.fn((fn: (state: WsState) => void) => {
      log.push("listen");
      listeners.add(fn);
      return () => { log.push("unlisten"); listeners.delete(fn); };
    }),
    _start: vi.fn(() => { log.push("start"); }),
    _stop: vi.fn(() => { log.push("stop"); }),
  };
  return { client: client as unknown as ScadexClient, spies: client, log, emit: (state: WsState) => listeners.forEach(fn => fn(state)), listeners };
}

describe("ScadexProvider and useClient", () => {
  const within = (client: ScadexClient) => ({ children }: { children: ReactNode }) => createElement(ScadexProvider, { client, children });

  it("gives the components below it the client and the state of its connection", () => {
    const fake = fakeClient("connected");

    const { result } = renderHook(() => useClient(), { wrapper: within(fake.client) });

    expect(result.current.client).toBe(fake.client);
    expect(result.current.connectionState).toBe("connected");
  });

  it("listens for the connection before it starts the client, so the first change is not missed", () => {
    const fake = fakeClient();

    renderHook(() => useClient(), { wrapper: within(fake.client) });

    expect(fake.log).toEqual(["listen", "start"]);
  });

  it("stops the client and stops listening when it goes away", () => {
    const fake = fakeClient();
    const { unmount } = renderHook(() => useClient(), { wrapper: within(fake.client) });

    unmount();

    expect(fake.log).toEqual(["listen", "start", "unlisten", "stop"]);
    expect(fake.listeners.size).toBe(0);
  });

  it("follows the connection's state as it changes", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useClient(), { wrapper: within(fake.client) });

    act(() => fake.emit("connecting"));
    expect(result.current.connectionState).toBe("connecting");
    act(() => fake.emit("connected"));
    expect(result.current.connectionState).toBe("connected");
    act(() => fake.emit("error"));
    expect(result.current.connectionState).toBe("error");
  });

  it("moves from one client to the next: the old one is stopped and no longer listened to, the new one started", () => {
    const first = fakeClient();
    const second = fakeClient();
    let current = first.client;
    const { rerender, result } = renderHook(() => useClient(), { wrapper: ({ children }: { children: ReactNode }) => createElement(ScadexProvider, { client: current, children }) });
    current = second.client;
    rerender();

    expect(first.log).toEqual(["listen", "start", "unlisten", "stop"]);
    expect(second.log).toEqual(["listen", "start"]);
    expect(result.current.client).toBe(second.client);
    act(() => first.emit("connected"));
    expect(result.current.connectionState).not.toBe("connected");
  });

  it("starts a real client's connection and shows each step of it, the first one included", () => {
    const client = new ScadexClient("http://gateway");

    const { result, unmount } = renderHook(() => useClient(), { wrapper: within(client) });
    expect(result.current.connectionState).toBe("connecting");

    act(() => FakeSocket.last.open());
    expect(result.current.connectionState).toBe("connected");

    act(() => FakeSocket.last.drop());
    expect(result.current.connectionState).toBe("disconnected");

    unmount();
    expect(client.getConnectionLifecycle()).toBe("closed");
  });

  it("says what is missing when there is no provider above it", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useClient())).toThrow("useClient must be used inside <ScadexProvider>");
  });
});

describe("WsProvider and useWs, which older code still uses", () => {
  it("starts the manager it is given, reports its state, and stops it on the way out", () => {
    const manager = new WebSocketManager();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(WsProvider, { client: manager, children });

    const { result, unmount } = renderHook(() => useWs(), { wrapper });
    expect(result.current.ws).toBe(manager);
    expect(result.current.wsState).toBe("connecting");

    act(() => FakeSocket.last.open());
    expect(result.current.wsState).toBe("connected");

    unmount();
    expect(manager.getLifecycle()).toBe("closed");
    expect(FakeSocket.last.closed).toBe(true);
  });

  it("works under a ScadexProvider alone, handing out the client where it used to hand out the manager", () => {
    const fake = fakeClient("connected");
    const wrapper = ({ children }: { children: ReactNode }) => createElement(ScadexProvider, { client: fake.client, children });

    const { result } = renderHook(() => useWs(), { wrapper });

    expect(result.current.ws).toBe(fake.client);
    expect(result.current.wsState).toBe("connected");
  });

  it("says what is missing when there is no provider of either kind", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useWs())).toThrow("useWs must be used within a WsProvider or ScadexProvider");
  });
});

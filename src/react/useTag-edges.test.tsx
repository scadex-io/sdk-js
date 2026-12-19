// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "../../test-support/render-hook.js";
import { createElement, type ReactNode } from "react";
import { useTag } from "./useTag.js";
import { ScadexContext } from "./ScadexContext.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { TagValueMessage } from "../client/websocket.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function fakeClient() {
  let handler: ((message: TagValueMessage) => void) | null = null;
  const write = vi.fn(async (_path: string, _value: unknown) => undefined);
  const subscribe = vi.fn((_path: string, next: (message: TagValueMessage) => void) => { handler = next; return () => { handler = null; }; });
  return {
    client: { subscribe, write } as unknown as ScadexClient,
    subscribe, write,
    send: (message: Partial<TagValueMessage>) => act(() => { handler!({ path: "A", value: 1, quality: "Good", timestamp: 1, ...message }); }),
  };
}

describe("useTag in the details", () => {
  it("is loading, with nothing in it, until the first value", () => {
    const fake = fakeClient();

    const { result } = renderHook(() => useTag("A", { client: fake.client }));

    expect(result.current).toMatchObject({
      path: "A", value: undefined, quality: undefined, good: false, loading: true, pending: false, replayed: false, message: undefined,
    });
  });

  it("passes on what the gateway said about the value: its text, unit, time and why it is not good", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useTag<number>("A", { client: fake.client }));

    fake.send({ value: 12.5, quality: "Bad", qualityDetail: "Sensor lost", formattedValue: "12.5 bar", unit: "bar", timestamp: 99 });

    expect(result.current).toMatchObject({
      value: 12.5, quality: "Bad", good: false, qualityDetail: "Sensor lost", formattedValue: "12.5 bar", unit: "bar", timestamp: 99, loading: false,
    });
    expect(result.current.message).toMatchObject({ path: "A", value: 12.5 });
  });

  it.each([
    ["Good", true], ["good", true], ["GOOD", true],
    ["Bad", false], ["Uncertain", false], ["", false], ["Good enough", false],
  ])("reads the quality %j as good: %s", (quality, good) => {
    const fake = fakeClient();
    const { result } = renderHook(() => useTag("A", { client: fake.client }));

    fake.send({ quality });

    expect(result.current.good).toBe(good);
  });

  it("says when the value is a write on its way, or one from a replay of the past", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useTag("A", { client: fake.client }));

    fake.send({ pending: true });
    expect(result.current).toMatchObject({ pending: true, replayed: false });
    fake.send({ pending: false, replayed: true });
    expect(result.current).toMatchObject({ pending: false, replayed: true });
  });

  it("keeps a value of zero, false or an empty text as a value, not as loading", () => {
    const fake = fakeClient();
    const { result } = renderHook(() => useTag("A", { client: fake.client }));

    for (const value of [0, false, ""]) {
      fake.send({ value });
      expect(result.current).toMatchObject({ value, loading: false });
    }
  });

  it.each([null, undefined])("holds no subscription and is not loading for %s, and cannot write", async path => {
    const fake = fakeClient();
    const { result } = renderHook(() => useTag(path, { client: fake.client }));

    expect(fake.subscribe).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ path: null, loading: false, value: undefined });
    await expect(result.current.write(1)).rejects.toThrow("useTag: no tag to write");
    expect(fake.write).not.toHaveBeenCalled();
  });

  it("hands the failure of a write to whoever wrote", async () => {
    const fake = fakeClient();
    fake.write.mockRejectedValueOnce(new Error("Access denied"));
    const { result } = renderHook(() => useTag("A", { client: fake.client }));

    await expect(result.current.write(5)).rejects.toThrow("Access denied");
  });

  it("uses the provider's client when none is passed in", () => {
    const fake = fakeClient();
    const wrapper = ({ children }: { children: ReactNode }) => createElement(ScadexContext.Provider, { value: { client: fake.client, connectionState: "connected" } }, children);

    const { result } = renderHook(() => useTag("A"), { wrapper });
    fake.send({ value: 7 });

    expect(result.current.value).toBe(7);
  });

  it("says what is missing when it has no client", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useTag("A"))).toThrow("useTag: no client available");
  });
});

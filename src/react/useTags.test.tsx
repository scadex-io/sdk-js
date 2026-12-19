// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "../../test-support/render-hook.js";
import { createElement, type ReactNode } from "react";
import { useTags } from "./useTags.js";
import { ScadexContext } from "./ScadexContext.js";
import type { ScadexClient } from "../client/scadex-client.js";
import type { Tag } from "../types/index.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const tag = (path: string) => ({ id: path, path, name: path, kind: "memory", enabled: true }) as unknown as Tag;

/** An answer the test gives when it chooses to, so a request can be seen while it is still waiting. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function clientListing(list: () => Promise<Tag[]>) {
  const spy = vi.fn(list);
  return { client: { tags: { list: spy } } as unknown as ScadexClient, list: spy };
}

describe("useTags", () => {
  it("is loading with nothing until the gateway answers, then holds the tags", async () => {
    const answer = deferred<Tag[]>();
    const { client, list } = clientListing(() => answer.promise);

    const { result } = renderHook(() => useTags({ client }));
    expect(result.current).toMatchObject({ tags: [], isLoading: true, error: null });

    await act(async () => { answer.resolve([tag("A"), tag("B")]); await answer.promise; });

    expect(result.current.tags.map(t => t.path)).toEqual(["A", "B"]);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("asks for the tags tree only, never the types", async () => {
    const { client, list } = clientListing(() => Promise.resolve([]));

    renderHook(() => useTags({ client }));
    await act(async () => { await Promise.resolve(); });

    expect(list).toHaveBeenCalledWith({ tree: "tags" });
  });

  it.each([
    ["the reason of an error", new Error("HTTP 500: Database is down"), "HTTP 500: Database is down"],
    ["a plain message for something that is not an error", "nope", "Failed to fetch tags"],
  ])("reports %s", async (_label, failure, message) => {
    const answer = deferred<Tag[]>();
    const { client } = clientListing(() => answer.promise);
    const { result } = renderHook(() => useTags({ client }));

    await act(async () => { answer.reject(failure); await answer.promise.catch(() => undefined); });

    expect(result.current).toMatchObject({ tags: [], isLoading: false, error: message });
  });

  it("reads again on refetch: loading, with the old error gone, then the new tags", async () => {
    const first = deferred<Tag[]>();
    const second = deferred<Tag[]>();
    const answers = [first, second];
    let asked = 0;
    const { client, list } = clientListing(() => answers[asked++]!.promise);
    const { result } = renderHook(() => useTags({ client }));
    await act(async () => { first.reject(new Error("down")); await first.promise.catch(() => undefined); });
    expect(result.current.error).toBe("down");

    let refetched!: Promise<void>;
    act(() => { refetched = result.current.refetch(); });
    expect(result.current).toMatchObject({ isLoading: true, error: null });

    await act(async () => { second.resolve([tag("C")]); await refetched; });
    expect(result.current.tags.map(t => t.path)).toEqual(["C"]);
    expect(result.current).toMatchObject({ isLoading: false, error: null });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("uses the client of the provider above it, unless one is passed in", async () => {
    const fromProvider = clientListing(() => Promise.resolve([tag("provider")]));
    const passedIn = clientListing(() => Promise.resolve([tag("passed")]));
    const wrapper = ({ children }: { children: ReactNode }) => createElement(ScadexContext.Provider, { value: { client: fromProvider.client, connectionState: "connected" } }, children);

    const viaProvider = renderHook(() => useTags(), { wrapper });
    await act(async () => { await Promise.resolve(); });
    const viaOption = renderHook(() => useTags({ client: passedIn.client }), { wrapper });
    await act(async () => { await Promise.resolve(); });

    expect(viaProvider.result.current.tags.map(t => t.path)).toEqual(["provider"]);
    expect(viaOption.result.current.tags.map(t => t.path)).toEqual(["passed"]);
    expect(fromProvider.list).toHaveBeenCalledTimes(1);
  });

  it("says what is missing when it has no client", () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => renderHook(() => useTags())).toThrow("useTags: no client available");
  });

  it("reads from the new client when the client changes", async () => {
    const one = clientListing(() => Promise.resolve([tag("one")]));
    const two = clientListing(() => Promise.resolve([tag("two")]));
    const { result, rerender } = renderHook(({ client }: { client: ScadexClient }) => useTags({ client }), { initialProps: { client: one.client } });
    await act(async () => { await Promise.resolve(); });
    expect(result.current.tags.map(t => t.path)).toEqual(["one"]);

    rerender({ client: two.client });
    await act(async () => { await Promise.resolve(); });

    expect(result.current.tags.map(t => t.path)).toEqual(["two"]);
    expect(two.list).toHaveBeenCalledTimes(1);
  });

  // A read that was started for the old client lands after the new client's: it must not replace what the new one answered.
  it("is not overwritten by a slower answer from a client it has already left", async () => {
    const slow = deferred<Tag[]>();
    const quick = deferred<Tag[]>();
    const old = clientListing(() => slow.promise);
    const current = clientListing(() => quick.promise);
    const { result, rerender } = renderHook(({ client }: { client: ScadexClient }) => useTags({ client }), { initialProps: { client: old.client } });
    rerender({ client: current.client });

    await act(async () => { quick.resolve([tag("current")]); await quick.promise; });
    await act(async () => { slow.resolve([tag("old")]); await slow.promise; });

    expect(result.current.tags.map(t => t.path)).toEqual(["current"]);
  });
});

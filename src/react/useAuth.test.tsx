// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { act, createElement, useEffect, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { useAuth } from "./useAuth.js";

// Rendered with this package's own React and react-dom, so the hook and the renderer share one React.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Result = ReturnType<typeof useAuth>;
type Source = { getSession: () => Promise<unknown> };

function render(element: ReactElement) {
  const root = createRoot(document.createElement("div"));
  act(() => root.render(element));
  return { rerender: (next: ReactElement) => act(() => root.render(next)), unmount: () => act(() => root.unmount()) };
}

function Probe({ source, onResult }: { source: Source; onResult: (r: Result) => void }) {
  const auth = useAuth(source);
  useEffect(() => onResult(auth));
  return null;
}

/** A source whose answers the test releases by hand, in any order. */
function deferred() {
  const calls: { resolve: (v: unknown) => void; reject: (e: unknown) => void }[] = [];
  const source: Source = { getSession: () => new Promise((resolve, reject) => { calls.push({ resolve, reject }); }) };
  return { source, calls };
}
const settle = () => act(async () => { await Promise.resolve(); });
const ada = { session: { id: "s1" }, user: { id: "u1", name: "Ada" } };

describe("useAuth", () => {
  it("is loading until the session is read, then signed in with the user", async () => {
    const { source, calls } = deferred();
    let last!: Result;
    render(createElement(Probe, { source, onResult: r => { last = r; } }));
    expect(last).toMatchObject({ isLoading: true, isAuthenticated: false, user: null, status: "loading" });

    calls[0]!.resolve(ada);
    await settle();
    expect(last).toMatchObject({ isLoading: false, isAuthenticated: true, status: "signed-in", error: null });
    expect(last.user).toBe(ada.user);
    expect(last.session).toBe(ada);
  });

  it("clears the user after a sign-out: the read that answers nobody leaves nobody signed in", async () => {
    const first = deferred();
    const second = deferred();
    let last!: Result;
    const onResult = (r: Result) => { last = r; };
    const { rerender } = render(createElement(Probe, { source: first.source, onResult }));
    first.calls[0]!.resolve(ada);
    await settle();
    expect(last.isAuthenticated).toBe(true);

    rerender(createElement(Probe, { source: second.source, onResult }));
    second.calls[0]!.resolve(null);
    await settle();

    expect(last.user).toBeNull();
    expect(last.session).toBeNull();
    expect(last.isAuthenticated).toBe(false);
    expect(last.status).toBe("signed-out");
  });

  it("is loading again while a new source is read, with nobody known until it answers", async () => {
    const first = deferred();
    const second = deferred();
    let last!: Result;
    const onResult = (r: Result) => { last = r; };
    const { rerender } = render(createElement(Probe, { source: first.source, onResult }));
    first.calls[0]!.resolve(null);
    await settle();
    expect(last).toMatchObject({ isLoading: false, status: "signed-out" });

    rerender(createElement(Probe, { source: second.source, onResult }));
    expect(last).toMatchObject({ isLoading: true, isAuthenticated: false, user: null, status: "loading" });
    second.calls[0]!.resolve(ada);
    await settle();
    expect(last).toMatchObject({ isLoading: false, isAuthenticated: true });
  });

  it("drops the answer of a read that was replaced, even when it lands last", async () => {
    const first = deferred();
    const second = deferred();
    let last!: Result;
    const onResult = (r: Result) => { last = r; };
    const { rerender } = render(createElement(Probe, { source: first.source, onResult }));
    rerender(createElement(Probe, { source: second.source, onResult }));

    second.calls[0]!.resolve(null);
    await settle();
    first.calls[0]!.resolve(ada);
    await settle();

    expect(last).toMatchObject({ isAuthenticated: false, status: "signed-out" });
  });

  it("reports a source that rejects or throws as an error, and clears it when the next read works", async () => {
    const first = deferred();
    let last!: Result;
    const onResult = (r: Result) => { last = r; };
    const { rerender } = render(createElement(Probe, { source: first.source, onResult }));
    first.calls[0]!.reject(new Error("Network down"));
    await settle();
    expect(last).toMatchObject({ error: "Network down", isLoading: false, isAuthenticated: false, status: "failed" });

    rerender(createElement(Probe, { source: { getSession: () => { throw new Error("Thrown at once"); } }, onResult }));
    await settle();
    expect(last.error).toBe("Thrown at once");

    const next = deferred();
    rerender(createElement(Probe, { source: next.source, onResult }));
    next.calls[0]!.resolve(ada);
    await settle();
    expect(last).toMatchObject({ error: null, isAuthenticated: true });
  });
});

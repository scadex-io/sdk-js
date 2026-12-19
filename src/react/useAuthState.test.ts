import { describe, expect, it } from "vitest";
import { INITIAL_AUTH, interpretSession, reduceAuth, type AuthEvent, type AuthState } from "./useAuthState";

const run = (state: AuthState, ...events: AuthEvent[]) => events.reduce(reduceAuth, state);
const ada = { id: "u1", name: "Ada" };
const signedIn = { session: { id: "s1" }, user: ada };

describe("interpretSession", () => {
  it("reads the session itself, with its user", () => {
    expect(interpretSession(signedIn)).toEqual({ kind: "signed-in", session: signedIn, user: ada });
  });

  it("reads nothing, null and non-objects as nobody signed in", () => {
    for (const none of [null, undefined, "", 0, false]) expect(interpretSession(none)).toEqual({ kind: "signed-out" });
  });

  it("reads a session without a user as nobody", () => {
    expect(interpretSession({})).toEqual({ kind: "signed-out" });
    expect(interpretSession({ session: { id: "s1" }, user: null })).toEqual({ kind: "signed-out" });
  });

  it("reads the better-auth client's own { data, error } shape, with error null as no error", () => {
    expect(interpretSession({ data: signedIn, error: null })).toEqual({ kind: "signed-in", session: signedIn, user: ada });
    expect(interpretSession({ data: null, error: null })).toEqual({ kind: "signed-out" });
  });

  it("reads an error as a failed read, not as a signed-out one", () => {
    expect(interpretSession({ data: null, error: { status: 500, message: "Gateway unreachable" } })).toEqual({ kind: "failed", message: "Gateway unreachable" });
    expect(interpretSession({ error: { status: 0 } })).toEqual({ kind: "failed", message: "Failed to load session" });
  });
});

describe("useAuth state", () => {
  it("starts loading, with nobody known", () => {
    expect(INITIAL_AUTH).toEqual({ kind: "loading", read: 0 });
  });

  it("signs in when the read finds a user, and signs out when a later read finds nobody", () => {
    const state = run(INITIAL_AUTH, { type: "read", read: 1 }, { type: "answer", read: 1, result: signedIn });
    expect(state).toEqual({ kind: "signed-in", read: 1, session: signedIn, user: ada });
    const after = run(state, { type: "read", read: 2 }, { type: "answer", read: 2, result: null });
    expect(after).toEqual({ kind: "signed-out", read: 2 });
  });

  it("is loading again, with nobody known, the moment another read begins", () => {
    const state = run(INITIAL_AUTH, { type: "read", read: 1 }, { type: "answer", read: 1, result: signedIn }, { type: "read", read: 2 });
    expect(state).toEqual({ kind: "loading", read: 2 });
  });

  it("clears an earlier failure when the next read succeeds", () => {
    const failed = run(INITIAL_AUTH, { type: "read", read: 1 }, { type: "failure", read: 1, message: "offline" });
    expect(failed).toEqual({ kind: "failed", read: 1, message: "offline" });
    expect(run(failed, { type: "read", read: 2 }, { type: "answer", read: 2, result: signedIn }).kind).toBe("signed-in");
  });

  it("drops the answer of a read that was replaced, however late it lands", () => {
    const second = run(INITIAL_AUTH, { type: "read", read: 1 }, { type: "read", read: 2 });
    expect(reduceAuth(second, { type: "answer", read: 1, result: signedIn })).toBe(second);
    expect(reduceAuth(second, { type: "failure", read: 1, message: "late" })).toBe(second);
    const done = reduceAuth(second, { type: "answer", read: 2, result: null });
    expect(done.kind).toBe("signed-out");
    // Read 1 landing after read 2 had answered still changes nothing.
    expect(reduceAuth(done, { type: "answer", read: 1, result: signedIn })).toBe(done);
  });

  it("ignores a second answer to the same read", () => {
    const done = run(INITIAL_AUTH, { type: "read", read: 1 }, { type: "answer", read: 1, result: signedIn });
    expect(reduceAuth(done, { type: "answer", read: 1, result: null })).toBe(done);
    expect(reduceAuth(done, { type: "failure", read: 1, message: "x" })).toBe(done);
  });
});

describe("useAuth state given something it does not know", () => {
  it("fails loudly for an event that does not exist, instead of carrying on in the wrong state", () => {
    expect(() => reduceAuth(INITIAL_AUTH, { type: "explode", read: 1 } as never)).toThrow("useAuth: unhandled");
  });
});

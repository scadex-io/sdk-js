import { describe, expect, it } from "vitest";
import { hasSocket, IDLE, RECONNECT_DELAY_MS, reduceSocket, wsStateOf, type SocketEvent, type SocketLifecycle } from "./socket-lifecycle";

const run = (state: SocketLifecycle, ...events: SocketEvent["type"][]) => events.reduce<SocketLifecycle>((s, type) => reduceSocket(s, { type }), state);
const kinds: SocketLifecycle["kind"][] = ["idle", "connecting", "open", "failing", "reconnecting", "closed"];
const at = (kind: SocketLifecycle["kind"]): SocketLifecycle => ({ kind } as SocketLifecycle);

describe("socket lifecycle", () => {
  it("opens: idle, connecting, open", () => {
    expect(run(IDLE, "connect").kind).toBe("connecting");
    expect(run(IDLE, "connect", "opened").kind).toBe("open");
  });

  it("is lost after an error: open, failing, reconnecting, connecting again", () => {
    expect(run(IDLE, "connect", "opened", "error").kind).toBe("failing");
    expect(run(IDLE, "connect", "opened", "error", "lost").kind).toBe("reconnecting");
    expect(run(IDLE, "connect", "opened", "error", "lost", "connect").kind).toBe("connecting");
  });

  it("is lost without an error too, and fails to open at all", () => {
    expect(run(IDLE, "connect", "opened", "lost").kind).toBe("reconnecting");
    expect(run(IDLE, "connect", "error", "lost").kind).toBe("reconnecting");
    expect(run(IDLE, "connect", "lost").kind).toBe("reconnecting");
  });

  it("stops from anywhere, and then neither connects nor opens until resumed", () => {
    for (const kind of kinds) expect(reduceSocket(at(kind), { type: "stop" }).kind).toBe("closed");
    const closed = at("closed");
    for (const type of ["connect", "opened", "error", "lost"] as const) expect(reduceSocket(closed, { type })).toBe(closed);
    expect(run(closed, "resume").kind).toBe("idle");
    expect(run(closed, "resume", "connect").kind).toBe("connecting");
  });

  it("changes nothing for an event that means nothing where it stands (the same object comes back)", () => {
    const meaningless: [SocketLifecycle["kind"], SocketEvent["type"]][] = [
      ["idle", "opened"], ["idle", "error"], ["idle", "lost"], ["idle", "resume"],
      ["connecting", "connect"], ["connecting", "resume"],
      ["open", "connect"], ["open", "opened"], ["open", "resume"],
      ["failing", "connect"], ["failing", "opened"], ["failing", "error"], ["failing", "resume"],
      ["reconnecting", "opened"], ["reconnecting", "error"], ["reconnecting", "lost"], ["reconnecting", "resume"],
      ["closed", "stop"],
    ];
    for (const [kind, type] of meaningless) {
      const state = at(kind);
      expect(reduceSocket(state, { type }), `${kind} + ${type}`).toBe(state);
    }
  });

  it("reports the state the public API has always used", () => {
    expect(kinds.map(kind => wsStateOf(at(kind)))).toEqual(["disconnected", "connecting", "connected", "error", "disconnected", "disconnected"]);
  });

  it("has a socket exactly while connecting, open or failing", () => {
    expect(kinds.filter(kind => hasSocket(at(kind)))).toEqual(["connecting", "open", "failing"]);
  });

  it("keeps the retry cadence the dashboard's copy and the e2e specs rely on", () => {
    expect(RECONNECT_DELAY_MS).toBe(3000);
  });
});

describe("socket lifecycle given something it does not know", () => {
  it("fails loudly for an event or a state that does not exist, instead of carrying on in the wrong state", () => {
    expect(() => reduceSocket(IDLE, { type: "explode" } as never)).toThrow("socket lifecycle: unhandled");
    expect(() => wsStateOf({ kind: "haunted" } as never)).toThrow("socket lifecycle: unhandled");
  });
});

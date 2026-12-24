import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebSocketManager } from "./websocket";

/** A socket that goes quiet the way a real one does when the other side is gone: it stays open, and closing it reports nothing. */
class QuietSocket {
  static OPEN = 1;
  static all: QuietSocket[] = [];
  static get last() { return QuietSocket.all.at(-1)!; }
  readyState = QuietSocket.OPEN;
  sent: string[] = [];
  closed = false;
  /** The gateway answers pings. */
  answers = true;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: () => void;
  onerror?: () => void;
  constructor() { QuietSocket.all.push(this); }
  send(text: string) {
    const { event } = JSON.parse(text) as { event: string };
    this.sent.push(event);
    if (event === "ping" && this.answers) this.deliver("pong", {});
  }
  close() { this.closed = true; }
  deliver(event: string, data: unknown) { this.onmessage?.({ data: JSON.stringify({ event, data }) }); }
}

const pings = (socket: QuietSocket) => socket.sent.filter(event => event === "ping").length;

describe("a link that goes quiet", () => {
  let manager: WebSocketManager;
  beforeEach(() => {
    vi.useFakeTimers();
    QuietSocket.all = [];
    vi.stubGlobal("WebSocket", QuietSocket);
    vi.stubGlobal("location", { protocol: "http:", host: "gateway" });
    manager = new WebSocketManager();
    manager.connect();
  });
  afterEach(() => { manager.disconnect(); vi.unstubAllGlobals(); vi.useRealTimers(); });

  it("stays up for as long as the gateway answers, however little there is to say", () => {
    QuietSocket.last.onopen!();
    vi.advanceTimersByTime(10 * 60_000);
    expect(manager.getState()).toBe("connected");
    expect(QuietSocket.all).toHaveLength(1);
  });

  it("is given up within about ten seconds when nothing answers, and tried again", () => {
    const socket = QuietSocket.last;
    socket.onopen!();
    vi.advanceTimersByTime(2_000); // the first ping has been answered
    socket.answers = false;
    const heard = manager.getLastHeard();
    vi.advanceTimersByTime(4_000);
    expect(manager.getState()).toBe("connected");
    vi.advanceTimersByTime(9_000);
    expect(manager.getState()).not.toBe("connected");
    expect(socket.closed).toBe(true);
    // when the values were last known to be live, not when that was noticed
    expect(manager.getLastHeard()).toBe(heard);
    vi.advanceTimersByTime(3_000);
    expect(QuietSocket.all).toHaveLength(2);
    // the old one reports its close minutes later: the new one is not touched
    QuietSocket.last.onopen!();
    socket.onclose!();
    expect(manager.getState()).toBe("connected");
  });

  it("asks nothing while values keep coming in", () => {
    const socket = QuietSocket.last;
    socket.onopen!();
    vi.advanceTimersByTime(2_000);
    const before = pings(socket);
    for (let second = 0; second < 60; second++) {
      socket.deliver("tag.value", { path: "clock", value: second, quality: "Good", timestamp: second });
      vi.advanceTimersByTime(1_000);
    }
    expect(pings(socket)).toBe(before);
  });

  it("is patient while the gateway is reading a long history, which holds up its answer", () => {
    const socket = QuietSocket.last;
    socket.onopen!();
    vi.advanceTimersByTime(2_000);
    socket.answers = false;
    manager.replay("plant.level", 0, 1_000).catch(() => {});
    vi.advanceTimersByTime(20_000);
    expect(manager.getState()).toBe("connected");
  });

  it("never gives up a quiet link to a gateway that doesn't know pings, and asks it once", () => {
    const socket = QuietSocket.last;
    socket.answers = false;
    socket.onopen!();
    vi.advanceTimersByTime(5 * 60_000);
    expect(manager.getState()).toBe("connected");
    expect(pings(socket)).toBe(1);
  });

  it("gives up an attempt that never opens for a new one", () => {
    vi.advanceTimersByTime(19_000);
    expect(QuietSocket.all).toHaveLength(2);
  });

  it("asks nothing any more once it is stopped", () => {
    const socket = QuietSocket.last;
    socket.onopen!();
    manager.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(socket.sent).toEqual([]);
    expect(QuietSocket.all).toHaveLength(1);
  });
});

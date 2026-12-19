/**
 * Where the one `/sync` socket stands, as ONE state.
 *
 * The manager used to keep this in four places that had to agree: `ws` (null or a socket), `state` (a string),
 * `stopped` (a boolean) and `reconnectTimer`. They did not always: `disconnect()` closed the socket and cleared `ws`,
 * the stale-socket guard in `onclose` then returned early, and `state` was left saying "connected" while
 * `isConnected()` said no. Here every move is one event and one pure function decides it.
 *
 *  - `idle`: nothing started yet.
 *  - `connecting`: a socket is opening (the first attempt, or a retry).
 *  - `open`: the socket is up.
 *  - `failing`: the socket reported an error and has not closed yet. Always followed by the close.
 *  - `reconnecting`: the socket was lost; the next attempt is waiting {@link RECONNECT_DELAY_MS}.
 *  - `closed`: stopped on purpose by `disconnect()`. Nothing retries until `resume()`.
 *
 * There is no state for "the gateway refused the session". A browser reports a refused upgrade (HTTP 401) as an
 * error and a close with code 1006, the same as a gateway that is down, so the code cannot tell them apart.
 */

/** How long a lost socket waits before the next attempt. The dashboard's "every 3 s" copy and its e2e specs rely on it. */
export const RECONNECT_DELAY_MS = 3000;

export type SocketLifecycle =
  | { kind: "idle" }
  | { kind: "connecting" }
  | { kind: "open" }
  | { kind: "failing" }
  | { kind: "reconnecting" }
  | { kind: "closed" };

export type SocketLifecycleKind = SocketLifecycle["kind"];

export type SocketEvent =
  /** A socket is being created. */
  | { type: "connect" }
  /** The current socket opened. */
  | { type: "opened" }
  /** The current socket reported an error. */
  | { type: "error" }
  /** The current socket closed without being asked to. */
  | { type: "lost" }
  /** `disconnect()`: stop, and do not retry. */
  | { type: "stop" }
  /** `resume()` after a stop: allowed to connect again. */
  | { type: "resume" };

/** What the public API has always called the state: connecting, connected, disconnected, error. */
export type SocketWsState = "connecting" | "connected" | "disconnected" | "error";

export const IDLE: SocketLifecycle = { kind: "idle" };

function assertNever(value: never): never {
  throw new Error(`socket lifecycle: unhandled ${JSON.stringify(value)}`);
}

/**
 * The move an event makes. An event that means nothing in the current state returns the SAME object, so a late
 * callback of a socket that was already replaced cannot change anything.
 */
export function reduceSocket(state: SocketLifecycle, event: SocketEvent): SocketLifecycle {
  switch (event.type) {
  case "connect":
    return state.kind === "idle" || state.kind === "reconnecting" ? { kind: "connecting" } : state;
  case "opened":
    return state.kind === "connecting" ? { kind: "open" } : state;
  case "error":
    return state.kind === "connecting" || state.kind === "open" ? { kind: "failing" } : state;
  case "lost":
    return state.kind === "connecting" || state.kind === "open" || state.kind === "failing" ? { kind: "reconnecting" } : state;
  case "stop":
    return state.kind === "closed" ? state : { kind: "closed" };
  case "resume":
    return state.kind === "closed" ? IDLE : state;
  default:
    return assertNever(event);
  }
}

/** The state the public API reports for a lifecycle. */
export function wsStateOf(state: SocketLifecycle): SocketWsState {
  switch (state.kind) {
  case "connecting": return "connecting";
  case "open": return "connected";
  case "failing": return "error";
  case "idle":
  case "reconnecting":
  case "closed":
    return "disconnected";
  default:
    return assertNever(state);
  }
}

/** A socket exists in exactly these states: `ws` is non-null if and only if this is true. */
export function hasSocket(state: SocketLifecycle): boolean {
  return state.kind === "connecting" || state.kind === "open" || state.kind === "failing";
}

/**
 * Where `useAuth` stands, as ONE state: reading the session, signed in, signed out, or failed to read it.
 *
 * It used to be four `useState`s (`user`, `session`, `isLoading`, `error`) fed by one async read, which could be
 * wrong in several ways at once: after a sign-out the read answered `null`, nothing was written, and `user` stayed
 * the previous user; a second read never set `isLoading` again; two reads could land out of order; an `error` was
 * never cleared by the read after it. Here every move is an event, and each read carries a number so that an
 * answer to a read that was replaced is dropped.
 */

export type AuthState =
  /** A read is under way. Nobody is known yet, whatever was known before. */
  | { kind: "loading"; read: number }
  | { kind: "signed-in"; read: number; session: unknown; user: unknown }
  | { kind: "signed-out"; read: number }
  | { kind: "failed"; read: number; message: string };

export type AuthEvent =
  /** A read of the session begins: the first, or the next after the source changed. */
  | { type: "read"; read: number }
  /** What read number `read` found. See {@link interpretSession}. */
  | { type: "answer"; read: number; result: unknown }
  /** Read number `read` threw. */
  | { type: "failure"; read: number; message: string };

export const INITIAL_AUTH: AuthState = { kind: "loading", read: 0 };

function assertNever(value: never): never {
  throw new Error(`useAuth: unhandled ${JSON.stringify(value)}`);
}

type Reading =
  | { kind: "signed-in"; session: unknown; user: unknown }
  | { kind: "signed-out" }
  | { kind: "failed"; message: string };

/**
 * What a read of the session means. A source answers with the session itself (`{ user, session }`), with `null` or
 * nothing for nobody, or with the better-auth client's own `{ data, error }`. An error is a failed read, not a
 * signed-out one. A session with no user is no session.
 */
export function interpretSession(result: unknown): Reading {
  if (result === null || typeof result !== "object") return { kind: "signed-out" };
  const record = result as Record<string, unknown>;
  if ("error" in record && record.error) {
    const error = record.error as { message?: unknown };
    return { kind: "failed", message: typeof error.message === "string" && error.message ? error.message : "Failed to load session" };
  }
  const payload = "data" in record && "error" in record ? record.data : result;
  if (payload === null || typeof payload !== "object") return { kind: "signed-out" };
  const user = (payload as { user?: unknown }).user ?? null;
  return user ? { kind: "signed-in", session: payload, user } : { kind: "signed-out" };
}

/**
 * The move an event makes. An answer to a read that is no longer the latest returns the SAME state, so a slow
 * read cannot overwrite a newer one.
 */
export function reduceAuth(state: AuthState, event: AuthEvent): AuthState {
  switch (event.type) {
  case "read":
    return { kind: "loading", read: event.read };
  case "answer": {
    if (event.read !== state.read || state.kind !== "loading") return state;
    const reading = interpretSession(event.result);
    switch (reading.kind) {
    case "signed-in": return { kind: "signed-in", read: state.read, session: reading.session, user: reading.user };
    case "signed-out": return { kind: "signed-out", read: state.read };
    case "failed": return { kind: "failed", read: state.read, message: reading.message };
    default: return assertNever(reading);
    }
  }
  case "failure":
    return event.read === state.read && state.kind === "loading" ? { kind: "failed", read: state.read, message: event.message } : state;
  default:
    return assertNever(event);
  }
}

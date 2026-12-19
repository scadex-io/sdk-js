import { useEffect, useReducer, useRef } from "react";
import { INITIAL_AUTH, reduceAuth } from "./useAuthState.js";

interface UseAuthResult {
  user: unknown;
  session: unknown;
  /** True while a read of the session is under way, the first one or the next after `auth` changed. */
  isLoading: boolean;
  isAuthenticated: boolean;
  error: string | null;
  /** The same thing as one word: loading, signed-in, signed-out or failed. */
  status: "loading" | "signed-in" | "signed-out" | "failed";
}

/**
 * Reads the session from `auth` once, and again whenever `auth` is a different object (a new source after signing
 * in or out). While a read is under way nobody is known, so `isLoading` is true and `user` is null; an answer to a
 * read that has since been replaced is dropped.
 */
export function useAuth(auth: { getSession: () => Promise<unknown> }): UseAuthResult {
  const [state, dispatch] = useReducer(reduceAuth, INITIAL_AUTH);
  const reads = useRef(0);

  useEffect(() => {
    const read = ++reads.current;
    dispatch({ type: "read", read });
    // Called inside an async function so that a source that throws at once is a failed read like any other.
    void (async () => auth.getSession())().then(
      result => dispatch({ type: "answer", read, result }),
      (err: unknown) => dispatch({ type: "failure", read, message: err instanceof Error ? err.message : "Failed to load session" }),
    );
  }, [auth]);

  return {
    user: state.kind === "signed-in" ? state.user : null,
    session: state.kind === "signed-in" ? state.session : null,
    isLoading: state.kind === "loading",
    isAuthenticated: state.kind === "signed-in",
    error: state.kind === "failed" ? state.message : null,
    status: state.kind,
  };
}

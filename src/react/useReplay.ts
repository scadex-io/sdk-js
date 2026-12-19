import { useContext, useSyncExternalStore } from "react";
import { ScadexClient } from "../client/scadex-client.js";
import { ScadexContext } from "./ScadexContext.js";
import type { ReplayModeState } from "../client/websocket.js";

/**
 * The replay this dashboard is in, or null while it shows live data. Re-renders on each report of the
 * replay's position (a few times a second), so use it where that is wanted: the clock, not a whole screen.
 *
 * While there is one, `useTagValues`, `useAlarms` and `client.subscribe` all deliver the replayed past.
 */
export function useReplay(opts?: { client?: ScadexClient }): ReplayModeState | null {
  const ctxClient = useContext(ScadexContext)?.client;
  const client = opts?.client ?? ctxClient;
  if (!client) {
    throw new Error(
      "useReplay: no client available. Wrap your component tree with " +
        "<ScadexProvider client={…}> or pass { client } explicitly.",
    );
  }
  return useSyncExternalStore(
    handler => client.onReplayChange(handler),
    () => client.getReplay(),
    () => null,
  );
}

/**
 * One thing about the replay, such as whether there is one or which it is. Re-renders only when that changes, not on
 * each report of the position: for a screen or chart that must start over when the replay does, but not draw four
 * times a second for it.
 */
export function useReplaySelector<T>(select: (state: ReplayModeState | null) => T, opts?: { client?: ScadexClient }): T {
  const ctxClient = useContext(ScadexContext)?.client;
  const client = opts?.client ?? ctxClient;
  if (!client) {
    throw new Error(
      "useReplaySelector: no client available. Wrap your component tree with " +
        "<ScadexProvider client={…}> or pass { client } explicitly.",
    );
  }
  return useSyncExternalStore(
    handler => client.onReplayChange(handler),
    () => select(client.getReplay()),
    () => select(null),
  );
}

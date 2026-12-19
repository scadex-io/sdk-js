import type { ScadexClient } from "../client/scadex-client.js";
import type { TagValueMessage } from "../client/websocket.js";

export const LOST_CONNECTION = "No connection to the gateway. This is the last value that arrived.";

/** A value held while the connection is down: still there to show, no longer one to trust. */
export const asStale = (msg: TagValueMessage): TagValueMessage =>
  ({ ...msg, quality: "Bad", qualityDetail: LOST_CONNECTION, stale: true, pending: false });

/**
 * Subscribes to a tag and tells the truth about the link: when the connection drops, the value held is handed on again as stale, and so
 * is anything delivered while it is down (a value the client remembers, a write it takes back). What the gateway sends once the link is
 * up again replaces it.
 */
export function subscribeHonestly(client: ScadexClient, path: string, handler: (msg: TagValueMessage) => void): () => void {
  // A stand-in client in a test may have no connection to speak of; a real one always does.
  const linked = () => (client.getConnectionState?.() ?? "connected") === "connected";
  let held: TagValueMessage | undefined;
  const stopWatching = client.onConnectionStateChange?.(state => {
    if (state !== "connected" && held && !held.stale) handler((held = asStale(held)));
  });
  const unsubscribe = client.subscribe(path, msg => handler((held = linked() ? msg : asStale(msg))));
  return () => {
    stopWatching?.();
    unsubscribe();
  };
}

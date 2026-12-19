import { useContext, useEffect, useRef, useState } from "react";
import { ScadexClient } from "../client/scadex-client.js";
import { ScadexContext } from "./ScadexContext.js";
import type { TagValueMessage } from "../client/websocket.js";
import { subscribeHonestly } from "./staleness.js";

/**
 * Subscribes to live WebSocket value updates for the given tag paths.
 *
 * Reads the {@link ScadexClient} from the nearest {@link ScadexProvider} by
 * default. Pass `{ client }` to use a specific client instance instead.
 *
 * Returns a plain `Record<path, TagValueMessage>`. When the connection drops, the values held are given again with quality "Bad" and
 * `stale: true`, until the gateway sends new ones. For connection status use `useClient().connectionState`.
 *
 * @example
 * ```tsx
 * // Default — uses the ScadexProvider in the tree:
 * const values = useTagValues(["site.tank1.level", "site.pump1.speed"]);
 *
 * // Override for multi-instance or testing:
 * const values = useTagValues(["path"], { client: otherClient });
 * ```
 */
export function useTagValues(
  paths: string[],
  opts?: { client?: ScadexClient },
): Record<string, TagValueMessage> {
  const ctxClient = useContext(ScadexContext)?.client;
  const client = opts?.client ?? ctxClient;

  if (!client) {
    throw new Error(
      "useTagValues: no client available. " +
        "Wrap your component tree with <ScadexProvider client={…}> " +
        "or pass { client } explicitly.",
    );
  }

  const [values, setValues] = useState<Record<string, TagValueMessage>>({});
  const unsubs = useRef<Map<string, () => void>>(new Map());

  // Stable key so the effect doesn't re-run on every render when the caller
  // creates the array inline.
  const pathsKey = paths.join("\x00");

  useEffect(() => {
    const currentPaths = new Set(paths);

    // Unsubscribe from paths that were removed.
    for (const [path, unsub] of unsubs.current) {
      if (!currentPaths.has(path)) {
        unsub();
        unsubs.current.delete(path);
      }
    }

    // Subscribe to new paths.
    for (const path of currentPaths) {
      if (unsubs.current.has(path)) continue;
      unsubs.current.set(
        path,
        subscribeHonestly(client, path, (msg) => {
          setValues((prev) => ({ ...prev, [path]: msg }));
        }),
      );
    }

    return () => {
      for (const unsub of unsubs.current.values()) unsub();
      unsubs.current.clear();
    };
  }, [client, pathsKey]);

  return values;
}

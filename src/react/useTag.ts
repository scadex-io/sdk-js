import { useCallback, useContext, useEffect, useState } from "react";
import type { ScadexClient } from "../client/scadex-client.js";
import { ScadexContext } from "./ScadexContext.js";
import type { TagValueMessage } from "../client/websocket.js";
import { subscribeHonestly } from "./staleness.js";

/** One tag as a component uses it: its live value and quality, and a way to write it. */
export interface UseTagResult<T = unknown> {
  path: string | null;
  /** The live value; undefined until the gateway has sent one. */
  value: T | undefined;
  /** As the gateway says it, such as "Good" or "Bad". */
  quality: string | undefined;
  /** True only for a value of good quality: the one to trust for logic and colour. */
  good: boolean;
  /** The connection dropped and nothing has arrived since: the value is the last one that did, and `good` is false. */
  stale: boolean;
  /** Why the quality isn't good, when the gateway says. */
  qualityDetail: string | undefined;
  /** When the value was taken, in ms since 1970. */
  timestamp: number | undefined;
  /** The value as the gateway formats it, with its unit, when it does. */
  formattedValue: string | undefined;
  unit: string | undefined;
  /** No value yet: the subscription is new or the path doesn't exist. */
  loading: boolean;
  /** A write from this client is on its way and not confirmed yet (the value shown is the one written). */
  pending: boolean;
  /** True when the value comes from a replay of the past, not from the plant. */
  replayed: boolean;
  /** Writes the tag. Resolves when the gateway has accepted it; rejects when it refused or didn't answer. */
  write: (value: T) => Promise<void>;
  /** The raw frame, for anything not above. */
  message: TagValueMessage | undefined;
}

/**
 * Subscribes to one tag while the component is mounted, and unsubscribes when it unmounts or the path changes.
 *
 * Subscriptions are counted per client: ten components on one tag cost one subscription on the gateway, which sends
 * a connection only the tags it subscribes to. Pass `null` to subscribe to nothing (a tag that isn't known yet).
 *
 * @example
 * ```tsx
 * function Setpoint() {
 *   const sp = useTag<number>("Line1.Oven.Setpoint");
 *   if (sp.loading) return <span>…</span>;
 *   return <input type="number" defaultValue={sp.value} onBlur={e => sp.write(Number(e.target.value))} />;
 * }
 * ```
 */
export function useTag<T = unknown>(path: string | null | undefined, opts?: { client?: ScadexClient }): UseTagResult<T> {
  const ctxClient = useContext(ScadexContext)?.client;
  const client = opts?.client ?? ctxClient;
  if (!client) {
    throw new Error("useTag: no client available. Wrap your component tree with <ScadexProvider client={…}> or pass { client } explicitly.");
  }

  const key = path ?? null;
  const [message, setMessage] = useState<TagValueMessage | undefined>(undefined);

  useEffect(() => {
    setMessage(undefined);
    if (!key) return;
    // The client hands an already-known value to a new subscriber at once, so a second component on the same
    // tag doesn't wait for the next change.
    return subscribeHonestly(client, key, msg => setMessage(msg));
  }, [client, key]);

  const write = useCallback(
    (value: T) => (key ? client.write(key, value) : Promise.reject(new Error("useTag: no tag to write"))),
    [client, key],
  );

  const quality = message?.quality;
  return {
    path: key,
    value: message?.value as T | undefined,
    quality,
    good: !!quality && quality.toLowerCase() === "good",
    stale: !!message?.stale,
    qualityDetail: message?.qualityDetail,
    timestamp: message?.timestamp,
    formattedValue: message?.formattedValue,
    unit: message?.unit,
    loading: !!key && message === undefined,
    pending: !!message?.pending,
    replayed: !!message?.replayed,
    write,
    message,
  };
}

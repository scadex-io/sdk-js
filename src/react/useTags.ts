import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { ScadexClient } from "../client/scadex-client.js";
import { ScadexContext } from "./ScadexContext.js";
import type { Tag } from "../types/index.js";

interface UseTagsResult {
  tags: Tag[];
  isLoading: boolean;
  error: string | null;
  refetch: () => Promise<void>;
}

/**
 * Fetches and manages the tag list from the REST API: every provider's tags (not their types; see `tags.list`).
 *
 * Reads the {@link ScadexClient} from the nearest {@link ScadexProvider} by
 * default. Pass `{ client }` to use a specific client instance instead.
 *
 * @example
 * ```tsx
 * // Default — uses the ScadexProvider in the tree:
 * const { tags, isLoading, refetch } = useTags();
 *
 * // Override for multi-instance or testing:
 * const { tags } = useTags({ client: otherClient });
 * ```
 */
export function useTags(opts?: { client?: ScadexClient }): UseTagsResult {
  const ctxClient = useContext(ScadexContext)?.client;
  const client = opts?.client ?? ctxClient;

  if (!client) {
    throw new Error(
      "useTags: no client available. " +
        "Wrap your component tree with <ScadexProvider client={…}> " +
        "or pass { client } explicitly.",
    );
  }

  const [tags, setTags] = useState<Tag[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // The latest read started. An earlier one that answers after it, from this client or one since left, changes nothing.
  const latest = useRef(0);

  const refetch = useCallback(async () => {
    const mine = ++latest.current;
    setIsLoading(true);
    setError(null);
    try {
      const fetched = await client.tags.list({ tree: "tags" });
      if (mine === latest.current) setTags(fetched);
    } catch (err) {
      if (mine === latest.current) setError(err instanceof Error ? err.message : "Failed to fetch tags");
    } finally {
      if (mine === latest.current) setIsLoading(false);
    }
  }, [client]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  return { tags, isLoading, error, refetch };
}

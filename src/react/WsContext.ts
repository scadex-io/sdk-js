/**
 * @deprecated Use {@link ScadexProvider} and {@link useClient} instead.
 *
 * These shims keep the old WsProvider / useWs API working while the call
 * sites are migrated to the unified ScadexClient API.
 */

import {
  createContext,
  useContext,
  useEffect,
  useState,
  createElement,
  type ReactNode,
} from "react";
import { WebSocketManager } from "../client/websocket.js";
import type { WsState } from "../client/websocket.js";
import { ScadexContext } from "./ScadexContext.js";

interface WsContextValue {
  ws: WebSocketManager;
  wsState: WsState;
}

export const WsContext = createContext<WsContextValue | null>(null);

/** @deprecated Use ScadexProvider instead. */
export function WsProvider({
  client,
  children,
}: {
  client: WebSocketManager;
  children: ReactNode;
}) {
  const [wsState, setWsState] = useState<WsState>(client.getState());

  useEffect(() => {
    const unsub = client.onStateChange(setWsState);
    client.resume();
    return () => {
      unsub();
      client.disconnect();
    };
  }, [client]);

  return createElement(WsContext.Provider, { value: { ws: client, wsState } }, children);
}

/** @deprecated Use useClient() instead. */
export function useWs(): WsContextValue {
  const wsCtx = useContext(WsContext);
  if (wsCtx) return wsCtx;

  // Fall back to ScadexContext so call sites don't need a WsProvider
  // while migration to ScadexProvider is in progress.
  const scadexCtx = useContext(ScadexContext);
  if (scadexCtx) {
    return {
      ws: scadexCtx.client as unknown as WebSocketManager,
      wsState: scadexCtx.connectionState,
    };
  }

  throw new Error("useWs must be used within a WsProvider or ScadexProvider");
}

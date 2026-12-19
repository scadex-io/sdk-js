import {
  createContext,
  useContext,
  useEffect,
  useState,
  createElement,
  type ReactNode,
} from "react";
import { ScadexClient } from "../client/scadex-client.js";
import type { WsState } from "../client/websocket.js";

interface ScadexContextValue {
  client: ScadexClient;
  connectionState: WsState;
}

export const ScadexContext = createContext<ScadexContextValue | null>(null);

/**
 * Provides a {@link ScadexClient} to all descendant components and manages
 * the WebSocket connection lifecycle (connects on mount, disconnects on
 * unmount).
 *
 * @example
 * ```tsx
 * const client = new ScadexClient("https://gateway.example.com");
 *
 * function App() {
 *   return (
 *     <ScadexProvider client={client}>
 *       <MyDashboard />
 *     </ScadexProvider>
 *   );
 * }
 * ```
 */
export function ScadexProvider({
  client,
  children,
}: {
  client: ScadexClient;
  children: ReactNode;
}) {
  const [connectionState, setConnectionState] = useState<WsState>(
    client.getConnectionState(),
  );

  useEffect(() => {
    // Register listener BEFORE _start() so the "connecting" transition is
    // captured (it fires synchronously inside WebSocketManager.connect()).
    const unsub = client.onConnectionStateChange(setConnectionState);
    client._start();
    return () => {
      unsub();
      client._stop();
    };
  }, [client]);

  return createElement(
    ScadexContext.Provider,
    { value: { client, connectionState } },
    children,
  );
}

/**
 * Access the nearest {@link ScadexProvider}'s client and connection state.
 *
 * @throws if called outside a `ScadexProvider`.
 */
export function useClient(): ScadexContextValue {
  const ctx = useContext(ScadexContext);
  if (!ctx) {
    throw new Error(
      "useClient must be used inside <ScadexProvider>. " +
        "Wrap your app (or the authenticated section) with " +
        "<ScadexProvider client={client}>.",
    );
  }
  return ctx;
}

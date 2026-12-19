import { useCallback, useContext, useEffect, useMemo, useState } from "react";
import { ScadexClient } from "../client/scadex-client.js";
import { applyAlarmFrame } from "../client/websocket.js";
import { ScadexContext } from "./ScadexContext.js";
import { isShelved } from "../types/index.js";
import type { Alarm } from "../types/index.js";

// A slow socket loses its oldest queued frames, so the list must not rely on seeing all of them.
const RESYNC_MS = 30_000;

/**
 * The gateway's outstanding alarms, kept live over /sync.
 *
 * `activeCount` counts alarms whose condition holds now, acknowledged or not.
 * `alarms` also holds cleared alarms still waiting for an acknowledgement.
 * `loaded` is false until the gateway has answered: an empty list before then means nothing yet, not "no alarms".
 */
export function useAlarms(opts?: { client?: ScadexClient }) {
  const ctxClient = useContext(ScadexContext)?.client;
  const client = opts?.client ?? ctxClient;
  if (!client) {
    throw new Error(
      "useAlarms: no client available. Wrap your component tree with " +
        "<ScadexProvider client={…}> or pass { client } explicitly.",
    );
  }

  const [alarms, setAlarms] = useState<Alarm[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let snapshotSeen = false;
    let stopped = false;
    const unsubscribe = client.subscribeAlarms(frame => {
      if (frame.event === "alarm.snapshot") { snapshotSeen = true; setLoaded(true); setError(null); }
      setAlarms(current => applyAlarmFrame(current, frame));
    });
    // Whichever answers first fills the list. The socket's snapshot is newer than a read that started before it.
    client.alarms.active().then(list => {
      if (stopped || snapshotSeen) return;
      setAlarms(list);
      setLoaded(true);
      setError(null);
    }).catch(err => { if (!stopped && !snapshotSeen) setError(err); });
    const timer = setInterval(() => {
      client.alarms.active().then(list => { setAlarms(list); setLoaded(true); setError(null); }).catch(() => { /* the next tick tries again */ });
    }, RESYNC_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
      unsubscribe();
    };
  }, [client]);

  const acknowledge = useCallback(
    (alarm: Alarm) => client.alarms.acknowledge(alarm.id, alarm.occurrenceId),
    [client],
  );

  // A shelved alarm is deliberately silenced: it stays in `alarms` (listed under
  // "shelved" by the UI) but must not drive badges or banners.
  return useMemo(() => ({
    alarms,
    loaded,
    error,
    activeCount: alarms.filter(alarm => !isShelved(alarm) && (alarm.state === "active" || alarm.state === "acknowledged")).length,
    unacknowledgedCount: alarms.filter(alarm => !isShelved(alarm) && (alarm.state === "active" || alarm.state === "cleared")).length,
    acknowledge,
  }), [alarms, loaded, error, acknowledge]);
}

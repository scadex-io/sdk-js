/**
 * WebSocket client for SCADEX Gateway
 * Messages are {event, data} JSON objects.
 * Endpoint: /sync (not /ws)
 */

import type { Alarm, AlarmFrame } from "../types/index.js";
import { IDLE, RECONNECT_DELAY_MS, reduceSocket, wsStateOf, type SocketEvent, type SocketLifecycle, type SocketLifecycleKind } from "./socket-lifecycle.js";

export type TagValueMessage = {
  /**
   * Set by the React hooks, never by the gateway: the connection dropped and nothing has arrived since, so this is the last value that did.
   * Its `quality` is then "Bad".
   */
  stale?: boolean;
  path: string;
  value: unknown;
  quality: string;
  /** Why the quality isn't Good: a script's error message, a lost link, and so on. */
  qualityDetail?: string;
  timestamp: number;
  /** The original source value before scaling. Set only when the gateway
   *  applied a scaling transform; otherwise `value` is already the raw value. */
  rawValue?: unknown;
  formattedValue?: string;
  unit?: string;
  /** Numeral-style format pattern the gateway resolved for this value. */
  format?: string;
  /** True while an optimistic write is in-flight and not yet confirmed by the server. */
  pending?: boolean;
  /** True when the gateway says this value belongs to this user or session alone (a scoped memory tag). */
  private?: boolean;
  /**
   * True when the value comes from a replay, not from the plant: the dashboard is showing the past. `timestamp`
   * is then when it was recorded. Everything that reads `tag.value` frames gets these the same way.
   */
  replayed?: boolean;
};

/** How a history read is answered: `chart` for values that will be drawn, nothing for the values themselves. */
export type ReplayResolution = "chart";

export type ReplayReadOptions = {
  resolution?: ReplayResolution;
};

export type ReplayMessage = {
  path: string;
  start: number;
  end: number;
  points: { timestamp: number; value: unknown; quality: string }[];
  preBoundary: { timestamp: number; value: unknown; quality: string } | null;
  samples: number;
  /** Who answered: a history module's id, or "backbone" for the event backbone. */
  source?: string;
  /** The oldest time the source still has. A start before this can't be answered. */
  retainedFrom?: number | null;
  /** The read stopped before the end of the range, at coveredUntil. */
  truncated?: boolean;
  /** The newest time the source read or holds. */
  coveredUntil?: number | null;
  /** The history module is behind the live stream, so recent values may be missing. */
  catchingUp?: boolean;
  /** Parts of the range the history module never received. */
  gaps?: { from: number; to: number }[] | null;
  /** Why a history module did not answer when one is installed. */
  fallbackReason?: string | null;
};

/** One recorded value of a replay session, sent only to the socket that started it. Never live state. */
export type ReplayValueMessage = {
  id: string;
  path: string;
  value: unknown;
  quality: string;
  qualityDetail?: string;
  /** When the value was recorded, in Unix milliseconds. */
  timestamp: number;
  rawValue?: unknown;
  /** Part of the state the replay opens with (what the tag held at the start), not recorded after it. */
  initial?: boolean;
};

export type ReplayState = "playing" | "paused" | "finished" | "stopped" | "error";

export type ReplayStatusMessage = {
  id: string;
  state: ReplayState;
  start?: number;
  end?: number | null;
  /** The recorded time the replay has reached, in Unix milliseconds. */
  position?: number;
  /** How many values have been sent. */
  sent?: number;
  /** True once the opening state (every tag, the clock and the alarms at the start) has been sent. */
  opened?: boolean;
  /** Why it ended in error, or why it was refused. */
  message?: string | null;
  /** Something that did not stop the replay but that the person should know, such as alarms that could not be read. */
  warning?: string | null;
};

/** The alarms of a replay, sent to the one socket that started it. Never live state. */
export type ReplayAlarmMessage =
  | { id: string; kind: "snapshot"; alarms: Alarm[] }
  | { id: string; kind: "active" | "acknowledged" | "cleared" | "shelved" | "unshelved" | "updated" | "removed"; alarm: Alarm; at?: number };

/**
 * Where a replay stands for the dashboard. While there is one, every tag value and alarm a subscriber
 * is given is the replayed one, and nothing can be written.
 *
 *  - `starting`: asked for, the opening state not yet in; subscribers still see live values.
 *  - `playing` / `paused`: following the recording.
 *  - `finished`: the recording (or the range asked for) has ended. What was reached stays on show.
 *  - `error`: the gateway stopped it. What was reached stays on show.
 */
export type ReplayPhase = "starting" | "playing" | "paused" | "finished" | "error";

export interface ReplayModeState {
  /** The replay's id on the gateway. */
  id: string;
  /** Where the person asked it to begin, and (if they did) to end, in Unix milliseconds. */
  start: number;
  end: number | null;
  phase: ReplayPhase;
  /** The recorded time reached when the gateway last said so. Use `now()` on the client for the time shown now. */
  position: number;
  /** `Date.now()` when `position` was reported, so a playing replay can be carried on from it. */
  reportedAt: number;
  sent: number;
  message: string | null;
  warning: string | null;
}

/** What a change to the replay mode is about, for anything that wants to say so. */
export type ReplayNotice = { kind: "refused" | "stopped-by-gateway" | "resumed"; message: string };

/** Something the person tried to do that is not allowed while a replay is on. */
export interface ReplayBlocked {
  action: "write" | "screen script" | "acknowledge" | "shelve" | "unshelve";
  path?: string;
  message: string;
}

/** Why a write, a screen script or an alarm action was refused: the dashboard is showing the past. */
export class ReplayModeError extends Error {
  constructor(message = REPLAY_ON_MESSAGE) {
    super(message);
    this.name = "ReplayModeError";
  }
}

export const REPLAY_ON_MESSAGE = "Replay is on. Return to live to change values.";

/** The clock tag. A function of time, so a replay produces it itself: it is the one `[system]` tag that replays. */
export const GATEWAY_TIME_TAG = "[system]time";

/**
 * Tags a replay does not cover, which keep showing their live value while one is on: the gateway's own
 * diagnostics (except its clock), and values that belong to this user or session.
 */
function isLivePath(path: string, privatePaths: ReadonlySet<string>): boolean {
  return privatePaths.has(path) || (path.startsWith("[system]") && path !== GATEWAY_TIME_TAG);
}

/** Values a person's own browser or session holds, which are not the plant's. */
function writableInReplay(path: string, privatePaths: ReadonlySet<string>): boolean {
  return path.startsWith("[system]browser.") || privatePaths.has(path);
}

export interface ReplayOptions {
  /** Unix ms where the replay begins. */
  start: number;
  /** Unix ms where it ends; omit to run until it has caught up with the live stream. */
  end?: number;
  /** Tag paths to include, each exact or ending in `*` for a prefix. Omit for every tag. */
  paths?: string[];
}

export type WsState = "connecting" | "connected" | "disconnected" | "error";

/** Most severe first, then the most recent. */
function sortAlarms(alarms: Alarm[]): Alarm[] {
  return [...alarms].sort((a, b) => b.severity - a.severity || (b.activatedAt ?? 0) - (a.activatedAt ?? 0));
}

/** The outstanding alarms after a frame. Used by anything keeping a live list. */
export function applyAlarmFrame(alarms: Alarm[], frame: AlarmFrame): Alarm[] {
  if (frame.event === "alarm.snapshot") return sortAlarms(frame.data.alarms);
  const others = alarms.filter(alarm => alarm.id !== frame.data.id);
  return frame.data.state === "normal" ? others : sortAlarms([...others, frame.data]);
}

/** Client directives a server-side screen event script may return. */
export interface ScreenDirectives {
  navigate?: { screenId?: string; name?: string };
  openPopup?: { screenId?: string; name?: string; params?: Record<string, string>; width?: number; height?: number; modal?: boolean };
  openUrl?: { url: string; newTab?: boolean };
  toast?: { message: string; variant?: "default" | "success" | "warning" | "error" };
}

export interface ScreenEventInput {
  screenId: string;
  /** Component whose stored events fire; absent = screen-level event. */
  componentLocalId?: string;
  event: string;
  /** Index path addressing one action inside events[event] (through `then` chains). */
  actionPath?: number[];
  paramValues?: Record<string, string>;
  /** Event payload exposed to the script as `event` (e.g. the changed value). */
  value?: unknown;
}

export interface ScreenEventResult {
  requestId: string;
  ok: boolean;
  directives: ScreenDirectives[];
  errors: string[];
}

type WriteAck = { resolve: () => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };
type RequestAck = { resolve: (data: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };
type ReplayAck = {
  /** What was asked of the range (points, resolution), so that the same read wanted twice is asked once. */
  asked: string;
  resolve: (d: ReplayMessage) => void;
  reject: (e: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  promise: Promise<ReplayMessage>;
  expired: boolean;
};
type PendingEntry = { msg: TagValueMessage; timer: ReturnType<typeof setTimeout>; seq: number };

// Must exceed the OPC UA sampling interval (1 s) plus network round-trip so that
// a PLC-side instant reset (value bounces back before the next poll) still gets
// caught and the optimistic value is reverted.
const WRITE_OPTIMISTIC_TTL_MS = 2000;

/**
 * A link can end without anyone saying so: the gateway hangs, a cable is pulled, a firewall forgets the connection. The browser then keeps the
 * socket open and quiet, and old values look live. So the gateway is asked whether it is there (`ping`, answered with `pong`) when nothing has
 * arrived for a while, and a socket that stays silent after that is given up and opened again.
 */
/** How often a socket is looked at. */
const WATCH_EVERY_MS = 1_000;
/** Quiet for this long: ask. */
const PING_AFTER_SILENCE_MS = 5_000;
/** Asked, and still nothing after this long: the link is gone. */
const PONG_WITHIN_MS = 5_000;
/** The same while the gateway is working on something it was asked (a long history read holds up its answer). */
const PONG_WHILE_BUSY_MS = 45_000;
/** An attempt to connect that has not opened by then is given up for a new one. */
const OPEN_WITHIN_MS = 15_000;

export class WebSocketManager {
  // The socket, which exists exactly while `lifecycle` is connecting, open or failing.
  private ws: WebSocket | null = null;
  // Where the socket stands: the one source of getState(), isConnected()'s counterpart and the retry rules. See socket-lifecycle.ts.
  private lifecycle: SocketLifecycle = IDLE;
  private stateListeners = new Set<(s: WsState) => void>();
  private valueListeners = new Map<string, Set<(msg: TagValueMessage) => void>>();
  private subPaths = new Map<string, number>(); // refcount
  private alarmListeners = new Set<(frame: AlarmFrame) => void>();
  private replayValueListeners = new Set<(msg: ReplayValueMessage) => void>();
  private replayStatusListeners = new Set<(msg: ReplayStatusMessage) => void>();
  private tagTreeListeners = new Set<(parents: string[] | null) => void>();
  private viewListeners = new Set<() => void>();
  private openedBefore = false;
  private replayChangeListeners = new Set<(state: ReplayModeState | null) => void>();
  private replayNoticeListeners = new Set<(notice: ReplayNotice) => void>();
  private replayBlockedListeners = new Set<(blocked: ReplayBlocked) => void>();
  // The replay mode: null while live. Replaced, never mutated, so it can be handed to a React store as it is.
  private replayMode: ReplayModeState | null = null;
  // Every tag's value as the replay has reached it, whether or not anything subscribes to it yet.
  private replayValues = new Map<string, TagValueMessage>();
  // The opening state of a replay that is starting, which replaces the above all at once when it is complete.
  private replayIncoming = new Map<string, TagValueMessage>();
  private replayAlarms: Alarm[] = [];
  // The opening state has been delivered once, so subscribers may be given replayed values.
  private replayReady = false;
  // A replay (or a resumed one) is opening: its first values are held until all of them are in.
  private replayOpening = false;
  private replayPauseAfterOpen = false;
  // Paths the gateway has marked as this user's or session's own. They are not part of any replay.
  private privatePaths = new Set<string>();
  // Last value received from the server for each subscribed path.
  private lastServerValues = new Map<string, TagValueMessage>();
  // Optimistic write values shown while awaiting server confirmation.
  private pendingWrites = new Map<string, PendingEntry>();
  // Monotone per-path counter; guards revert races between concurrent writes.
  private pendingSeqs = new Map<string, number>();
  private writeAcks = new Map<string, WriteAck>();
  // By range, in the order asked. The gateway answers one socket's reads in that order and its answer doesn't say how it was
  // asked, so the order is what tells two reads of one range apart.
  private replayAcks = new Map<string, ReplayAck[]>();
  // Correlated request/response messages, keyed `${event}|${requestId}`.
  private requestAcks = new Map<string, RequestAck>();
  private requestSeq = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  /** When the gateway was last heard on this socket (when it opened, until something arrived). */
  private heardAt: number | null = null;
  /** The same, kept after the socket is gone. */
  private lastHeard: number | null = null;
  /** When it was asked whether it is there, while it has not been heard since. */
  private pingedAt: number | null = null;
  /** It has answered a ping before. A gateway from before 0.3.4 never does, and its silence then means nothing. */
  private answersPings = false;

  constructor() {}

  connect(): void {
    if (this.ws || this.lifecycle.kind === "closed") return;
    this.clearRetry();
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${proto}//${location.host}/sync`);
    this.ws = socket;
    this.move({ type: "connect" });
    this.watch(socket);

    socket.onopen = () => {
      // A socket replaced by disconnect() and resume() may still report that it opened; it is not the live one.
      if (this.ws !== socket) return;
      this.heard();
      this.move({ type: "opened" });
      // Whatever changed in the tag tree while this socket was down was never announced to it.
      if (this.openedBefore) this.tagTreeListeners.forEach(fn => fn(null));
      if (this.openedBefore) this.viewListeners.forEach(fn => fn());
      this.openedBefore = true;
      // Re-subscribe to all tracked paths
      for (const path of this.subPaths.keys()) {
        this.send("tag.subscribe", { path });
      }
      // The gateway answers with a snapshot, covering whatever changed while disconnected.
      if (this.alarmListeners.size > 0) this.send("alarm.subscribe", {});
      // A replay lived on the old socket. Carry on from where it had got to.
      if (this.replayMode) this.resumeReplayAfterReconnect();
    };

    socket.onmessage = ({ data }) => {
      if (this.ws === socket) this.heard();
      try {
        const parsed = JSON.parse(data as string);
        const msgs = Array.isArray(parsed) ? parsed : [parsed];
        for (const msg of msgs) this.handleMessage(msg);
      } catch { /* ignore malformed */ }
    };

    socket.onerror = () => { if (this.ws === socket) this.move({ type: "error" }); };
    socket.onclose = () => this.lose(socket);
  }

  /** The socket is gone, closed or given up: what hung on it is dropped, and a new one is tried in a moment. */
  private lose(socket: WebSocket): void {
    // A socket replaced by disconnect() and resume(), or given up, closes late; the live one must not be touched.
    if (this.ws !== socket) return;
    this.ws = null;
    this.stopWatching();
    // What this socket was asked is never answered on the next one. Those reads still time out.
    this.replayAcks.clear();
    // Revert all in-flight optimistic writes; the server state is unknown.
    const reverted = [...this.pendingWrites.keys()];
    for (const entry of this.pendingWrites.values()) clearTimeout(entry.timer);
    this.pendingWrites.clear();
    for (const path of reverted) {
      const shown = this.shownValue(path);
      if (shown) this.notifyListeners(path, shown);
    }
    this.move({ type: "lost" });
    this.reconnectTimer = setTimeout(() => { this.reconnectTimer = null; this.connect(); }, RECONNECT_DELAY_MS);
  }

  private heard(): void {
    this.heardAt = this.lastHeard = Date.now();
    this.pingedAt = null;
  }

  private watch(socket: WebSocket): void {
    this.stopWatching();
    const started = Date.now();
    let asked = false;
    this.heardAt = null;
    this.pingedAt = null;
    /** Given up: closing a socket nobody answers can take the browser minutes, so it is not waited for. */
    const giveUp = () => { this.lose(socket); socket.close(); };
    this.watchTimer = setInterval(() => {
      if (this.ws !== socket) return;
      const now = Date.now();
      if (this.heardAt === null) {
        if (now - started >= OPEN_WITHIN_MS) giveUp();
        return;
      }
      if (this.pingedAt !== null) {
        const patience = this.replayAcks.size > 0 || this.requestAcks.size > 0 ? PONG_WHILE_BUSY_MS : PONG_WITHIN_MS;
        if (this.answersPings && now - this.pingedAt >= patience) giveUp();
        return;
      }
      // the first one, right after opening, is only to learn whether this gateway answers at all; one that doesn't is not asked again
      const due = this.answersPings ? now - this.heardAt >= PING_AFTER_SILENCE_MS : !asked;
      if (!due) return;
      asked = true;
      this.pingedAt = now;
      this.send("ping", {});
    }, WATCH_EVERY_MS);
  }

  private stopWatching(): void {
    if (this.watchTimer) { clearInterval(this.watchTimer); this.watchTimer = null; }
  }

  disconnect(): void {
    // The state moves first: the socket's own close arrives with `this.ws` already cleared and is ignored.
    this.move({ type: "stop" });
    this.clearRetry();
    const socket = this.ws;
    this.ws = null;
    this.stopWatching();
    this.replayAcks.clear();
    socket?.close();
  }

  resume(): void {
    this.move({ type: "resume" });
    if (!this.ws) this.connect();
  }

  getState(): WsState { return wsStateOf(this.lifecycle); }

  /** Where the socket stands, one step finer than {@link getState}: idle, connecting, open, failing, reconnecting or closed. */
  getLifecycle(): SocketLifecycleKind { return this.lifecycle.kind; }

  onStateChange(fn: (s: WsState) => void): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  subscribe(path: string, handler: (msg: TagValueMessage) => void): () => void {
    const prev = this.subPaths.get(path) ?? 0;
    this.subPaths.set(path, prev + 1);
    if (prev === 0) this.send("tag.subscribe", { path });

    if (!this.valueListeners.has(path)) this.valueListeners.set(path, new Set());
    this.valueListeners.get(path)!.add(handler);

    // Replay the last known value to this subscriber immediately. Critical for
    // the refcounted re-subscribe case (prev > 0): no new `tag.subscribe` frame
    // is sent, so the gateway won't replay its cache — but a tag like an
    // hour/minute reading that only changes occasionally must still render its
    // current value the instant a component subscribes. For the very first
    // subscriber (prev === 0) lastServerValues is empty and the gateway's
    // on-subscribe reply fills it in.
    // Show pending optimistic value if one is in-flight, otherwise the last server value.
    const last = this.shownValue(path);
    if (last) handler(last);

    return () => {
      this.valueListeners.get(path)?.delete(handler);
      const cnt = (this.subPaths.get(path) ?? 1) - 1;
      if (cnt <= 0) {
        this.subPaths.delete(path);
        // Keep lastServerValues so re-subscribe (navigation back, popup reopen,
        // shared template paths) replays the last known value immediately instead
        // of waiting up to one OPC UA sampling interval for the first server reply.
        const pending = this.pendingWrites.get(path);
        if (pending) { clearTimeout(pending.timer); this.pendingWrites.delete(path); }
        this.send("tag.unsubscribe", { path });
      } else {
        this.subPaths.set(path, cnt);
      }
    };
  }

  /**
   * Told when the tag tree changes: tags added, removed, renamed or edited by anyone, or a folder the gateway fills
   * itself (such as `[system]clients`) gaining or losing a child. `parents` names the folders whose children changed
   * ("" is the root); `null` means reload everything shown, as after a reconnect. Returns an unsubscribe function.
   */
  onTagsChanged(handler: (parents: string[] | null) => void): () => void {
    this.tagTreeListeners.add(handler);
    return () => { this.tagTreeListeners.delete(handler); };
  }

  /**
   * Told when something about the views changed, whoever changed it, and after a reconnect (what changed meanwhile was never
   * announced). It names nothing: ask again for what is shown. Returns an unsubscribe function.
   */
  onViewsChanged(handler: () => void): () => void {
    this.viewListeners.add(handler);
    return () => { this.viewListeners.delete(handler); };
  }

  /**
   * Live alarm.* frames, beginning with an alarm.snapshot of what's outstanding.
   * Returns an unsubscribe function.
   */
  subscribeAlarms(handler: (frame: AlarmFrame) => void): () => void {
    this.alarmListeners.add(handler);
    if (this.replayMode) {
      // The replayed list, not the gateway's: the live snapshot is read again when the replay ends.
      if (this.replayReady) handler({ event: "alarm.snapshot", data: { alarms: this.replayAlarms } });
    } else {
      // Sent for later listeners too, since each needs a snapshot of its own to start from.
      this.send("alarm.subscribe", {});
    }
    return () => {
      this.alarmListeners.delete(handler);
      if (this.alarmListeners.size === 0) this.send("alarm.unsubscribe", {});
    };
  }

  write(path: string, value: unknown): Promise<void> {
    if (this.replayMode && !writableInReplay(path, this.privatePaths)) return Promise.reject(this.refuse("write", path));
    return new Promise((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        reject(new Error("WebSocket not connected")); return;
      }

      // Supersede any in-flight ACK wait for the same path.
      const existing = this.writeAcks.get(path);
      if (existing) { clearTimeout(existing.timer); existing.reject(new Error("Superseded")); }

      // Bump sequence so older pending timers / revertPending calls are no-ops.
      const seq = (this.pendingSeqs.get(path) ?? 0) + 1;
      this.pendingSeqs.set(path, seq);

      // Clear old pending timer — the new write takes over the optimistic slot.
      const oldPending = this.pendingWrites.get(path);
      if (oldPending) clearTimeout(oldPending.timer);

      // Optimistic update: show the written value immediately.
      const optimistic: TagValueMessage = { path, value, quality: 'Good', timestamp: Date.now(), pending: true };
      const pendingTimer = setTimeout(() => this.revertPending(path, seq), WRITE_OPTIMISTIC_TTL_MS);
      this.pendingWrites.set(path, { msg: optimistic, timer: pendingTimer, seq });
      this.notifyListeners(path, optimistic);

      const ackTimer = setTimeout(() => {
        this.writeAcks.delete(path);
        this.revertPending(path, seq);
        reject(new Error("Write timed out"));
      }, 5000);
      this.writeAcks.set(path, { resolve, reject, timer: ackTimer });
      this.send("tag.write", { path, value });
    });
  }

  /**
   * Reads a tag's recorded values for a range. By default the gateway returns up to `maxPoints` of them. Pass
   * `{ resolution: "chart" }` when the values are to be drawn: the gateway then answers at a fixed number of time buckets
   * across the range (a bucket per ten minutes on a day), keeping each bucket's lowest and highest value so a spike still
   * shows, and never more than `maxPoints`. Leave it out when you need values themselves, for a table or an export.
   */
  replay(path: string, start: number, end: number, maxPoints = 1000, options: ReplayReadOptions = {}): Promise<ReplayMessage> {
    const { resolution } = options;
    const range = `${path}|${start}|${end}`;
    const asked = `${maxPoints}|${resolution ?? ""}`;
    const existing = this.replayAcks.get(range)?.find(ack => ack.asked === asked && !ack.expired);
    if (existing) return existing.promise;

    let resolve!: (d: ReplayMessage) => void;
    let reject!: (e: Error) => void;
    const promise = new Promise<ReplayMessage>((res, rej) => { resolve = res; reject = rej; });
    const timer = setTimeout(() => {
      // It stays in line: its answer may still come, and must not be taken for the next read's.
      ack.expired = true;
      reject(new Error("Replay timed out"));
    }, 30000);
    const ack: ReplayAck = { asked, resolve, reject, timer, promise, expired: false };
    // A read that didn't go out has no answer to come, so it waits out its time without a place in the line.
    if (this.send("tag.replay", resolution ? { path, start, end, maxPoints, resolution } : { path, start, end, maxPoints })) {
      const line = this.replayAcks.get(range);
      if (line) line.push(ack);
      else this.replayAcks.set(range, [ack]);
    }
    return promise;
  }

  /** The read a `tag.replay` answer or refusal is for, taken out of line; none if it has given up waiting. */
  private takeReplayAck({ path, start, end }: { path: string; start: number; end: number }): ReplayAck | undefined {
    const range = `${path}|${start}|${end}`;
    const line = this.replayAcks.get(range);
    const ack = line?.shift();
    if (line?.length === 0) this.replayAcks.delete(range);
    if (!ack || ack.expired) return undefined;
    clearTimeout(ack.timer);
    return ack;
  }

  /**
   * Starts a replay of the recorded tag values and alarms on this socket, ending any earlier one, and puts this
   * client in replay mode: until `stopReplay`, subscribers are given the replayed value of each tag and the
   * replayed alarms instead of live ones, and writes are refused with a {@link ReplayModeError}. Live data,
   * other clients and the gateway are untouched. Omit `paths` to cover every tag.
   *
   * What a replay holds is the opening state (what each tag held at `start`, the clock, the alarms outstanding
   * then) and then the recording, at the pace it was recorded. Returns the replay's id.
   */
  startReplay(options: ReplayOptions): string {
    if (!this.isConnected()) throw new Error("The connection to the gateway is down, so a replay can't start.");
    const id = this.nextReplayId();
    // Starting another replay from within one: what is on show stays until the new opening state is complete.
    this.replayIncoming = new Map();
    this.replayOpening = true;
    this.replayPauseAfterOpen = false;
    this.send("replay.start", { id, ...options });
    this.setReplay({
      id, start: options.start, end: options.end ?? null, phase: "starting",
      position: options.start, reportedAt: Date.now(), sent: 0, message: null, warning: null,
    });
    return id;
  }

  pauseReplay(): void { this.send("replay.pause", {}); }
  resumeReplay(): void { this.send("replay.resume", {}); }

  /**
   * Ends the replay and goes back to live: every subscriber is given its tag's live value again at once, and the
   * alarm list is read afresh.
   */
  stopReplay(): void {
    this.send("replay.stop", {});
    if (this.replayMode) this.leaveReplay();
  }

  /** The replay this client is in, or null when it is live. */
  getReplay(): ReplayModeState | null { return this.replayMode; }

  isReplaying(): boolean { return this.replayMode !== null; }

  /**
   * The time the dashboard is showing: the replay's position, carried on from when the gateway last reported it
   * while it plays, or the present when live. For anything that draws "now" itself, such as a trend.
   */
  now(): number {
    const mode = this.replayMode;
    if (!mode || !this.replayReady) return Date.now();
    const carried = mode.phase === "playing" && this.isConnected() ? Date.now() - mode.reportedAt : 0;
    return Math.min(mode.end ?? Infinity, mode.position + carried);
  }

  /** Called with the replay mode whenever it changes: entering, leaving, each report of the position. */
  onReplayChange(handler: (state: ReplayModeState | null) => void): () => void {
    this.replayChangeListeners.add(handler);
    return () => { this.replayChangeListeners.delete(handler); };
  }

  /** The gateway refused or ended a replay, or it was resumed after a reconnect. */
  onReplayNotice(handler: (notice: ReplayNotice) => void): () => void {
    this.replayNoticeListeners.add(handler);
    return () => { this.replayNoticeListeners.delete(handler); };
  }

  /** Every time a write, screen script or alarm action was refused for being in replay. */
  onReplayBlocked(handler: (blocked: ReplayBlocked) => void): () => void {
    this.replayBlockedListeners.add(handler);
    return () => { this.replayBlockedListeners.delete(handler); };
  }

  /** The alarms outstanding at the replayed moment, or null when live. */
  getReplayAlarms(): Alarm[] | null { return this.replayMode ? this.replayAlarms : null; }

  /** @internal Refuses an action in replay, tells whoever listens, and returns the error to throw. */
  refuse(action: ReplayBlocked["action"], path?: string): ReplayModeError {
    const error = new ReplayModeError();
    const blocked: ReplayBlocked = { action, path, message: error.message };
    this.replayBlockedListeners.forEach(fn => fn(blocked));
    return error;
  }

  onReplayValue(handler: (msg: ReplayValueMessage) => void): () => void {
    this.replayValueListeners.add(handler);
    return () => { this.replayValueListeners.delete(handler); };
  }

  onReplayStatus(handler: (msg: ReplayStatusMessage) => void): () => void {
    this.replayStatusListeners.add(handler);
    return () => { this.replayStatusListeners.delete(handler); };
  }

  /**
   * Correlated request: sends `{event, data: {...data, requestId}}` and resolves
   * with the reply whose echoed `requestId` matches. The gateway WS protocol has
   * no per-message ids otherwise, so only handlers that echo `requestId`
   * (e.g. `screen.event`) can be used here.
   */
  request<T = unknown>(event: string, data: Record<string, unknown>, timeoutMs = 10_000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.ws?.readyState !== WebSocket.OPEN) {
        reject(new Error("WebSocket not connected")); return;
      }
      const requestId = `r${++this.requestSeq}-${Date.now().toString(36)}`;
      const key = `${event}|${requestId}`;
      const timer = setTimeout(() => {
        this.requestAcks.delete(key);
        reject(new Error(`${event} timed out`));
      }, timeoutMs);
      this.requestAcks.set(key, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.send(event, { ...data, requestId });
    });
  }

  /** Run a stored screen event script on the gateway (source never leaves the server). */
  screenEvent(input: ScreenEventInput): Promise<ScreenEventResult> {
    // A screen script can write to tags, so a replayed screen can't run one.
    if (this.replayMode) return Promise.reject(this.refuse("screen script"));
    return this.request<ScreenEventResult>("screen.event", { ...input });
  }

  isConnected(): boolean { return this.ws?.readyState === WebSocket.OPEN; }

  /** When the gateway was last heard, in Unix milliseconds, or null while nothing has been heard yet. After a drop it is when the link was last known to work. */
  getLastHeard(): number | null { return this.lastHeard; }

  isWriting(path: string): boolean { return this.pendingWrites.has(path); }

  /** The one place the lifecycle changes. Listeners hear of it when the state they see (see {@link getState}) changes. */
  private move(event: SocketEvent): void {
    const next = reduceSocket(this.lifecycle, event);
    if (next === this.lifecycle) return;
    const before = wsStateOf(this.lifecycle);
    this.lifecycle = next;
    const after = wsStateOf(next);
    if (after !== before) this.stateListeners.forEach(fn => fn(after));
  }

  private clearRetry(): void {
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
  }

  private send(event: string, data: unknown): boolean {
    if (this.ws?.readyState !== WebSocket.OPEN) return false;
    this.ws.send(JSON.stringify({ event, data }));
    return true;
  }

  private nextReplayId(): string { return `p${++this.requestSeq}-${Date.now().toString(36)}`; }

  private setReplay(state: ReplayModeState | null): void {
    this.replayMode = state;
    this.replayChangeListeners.forEach(fn => fn(state));
  }

  private amend(change: Partial<ReplayModeState>): void {
    if (this.replayMode) this.setReplay({ ...this.replayMode, ...change });
  }

  /** The value a subscriber is shown for a path now: the replayed one in replay, the live one otherwise. */
  private shownValue(path: string): TagValueMessage | undefined {
    if (this.replayMode && this.replayReady && !isLivePath(path, this.privatePaths)) return this.replayedValueFor(path);
    return this.pendingWrites.get(path)?.msg ?? this.lastServerValues.get(path);
  }

  /** Not having a recorded value for a tag at the replayed moment is a fact about that moment, so it is shown as one. */
  private replayedValueFor(path: string): TagValueMessage {
    return this.replayValues.get(path) ?? {
      path,
      value: null,
      quality: "Bad",
      qualityDetail: "No value was recorded for this tag at this time.",
      timestamp: this.replayMode?.start ?? Date.now(),
      replayed: true,
    };
  }

  /** The opening state is complete: every subscriber swaps to its replayed value, and the alarm list to the replayed one, at once. */
  private deliverReplayOpening(): void {
    this.replayValues = this.replayIncoming;
    this.replayIncoming = new Map();
    this.replayReady = true;
    this.replayOpening = false;
    for (const [path, handlers] of this.valueListeners) {
      if (isLivePath(path, this.privatePaths)) continue;
      const shown = this.replayedValueFor(path);
      handlers.forEach(fn => fn(shown));
    }
    this.dispatchAlarmFrame({ event: "alarm.snapshot", data: { alarms: this.replayAlarms } });
  }

  private dispatchAlarmFrame(frame: AlarmFrame): void {
    this.alarmListeners.forEach(fn => fn(frame));
  }

  /** Back to live: subscribers are handed the live values the socket has kept up to date meanwhile. */
  private leaveReplay(): void {
    this.replayReady = false;
    this.replayOpening = false;
    this.replayPauseAfterOpen = false;
    this.replayValues = new Map();
    this.replayIncoming = new Map();
    this.replayAlarms = [];
    this.setReplay(null);
    for (const [path, handlers] of this.valueListeners) {
      const live = this.pendingWrites.get(path)?.msg ?? this.lastServerValues.get(path);
      if (live) handlers.forEach(fn => fn(live));
    }
    // The live alarm frames were not passed on, so the list has to be read afresh.
    if (this.alarmListeners.size > 0) this.send("alarm.subscribe", {});
  }

  /** The socket came back: the gateway has forgotten the replay, so start it again from where it had got to. */
  private resumeReplayAfterReconnect(): void {
    const mode = this.replayMode;
    if (!mode || mode.phase === "finished" || mode.phase === "error") return;
    const id = this.nextReplayId();
    // Nothing played while the socket was down, so carry on from the last position reported.
    const position = Math.max(mode.start, mode.position);
    this.replayIncoming = new Map();
    this.replayOpening = true;
    this.replayPauseAfterOpen = mode.phase === "paused";
    this.send("replay.start", { id, start: position, ...(mode.end !== null ? { end: mode.end } : {}) });
    this.setReplay({ ...mode, id, phase: "starting", position, reportedAt: Date.now() });
  }

  private onReplayStatusFrame(d: ReplayStatusMessage): void {
    const mode = this.replayMode;
    if (!mode || d.id !== mode.id) return;
    if (d.state === "error" || d.state === "stopped") {
      if (!this.replayReady) {
        // Refused or failed before it ever opened: nothing was replayed, so go back to live and say why.
        this.leaveReplay();
        this.replayNoticeListeners.forEach(fn => fn({ kind: "refused", message: d.message ?? "The gateway could not start the replay." }));
        return;
      }
      if (d.state === "error") {
        this.amend({ phase: "error", message: d.message ?? "The gateway stopped the replay.", position: d.position ?? mode.position, reportedAt: Date.now() });
        this.replayNoticeListeners.forEach(fn => fn({ kind: "stopped-by-gateway", message: d.message ?? "The gateway stopped the replay." }));
      }
      return;
    }
    const wasOpening = this.replayOpening;
    const opened = d.opened === true;
    if (opened && wasOpening) {
      this.deliverReplayOpening();
      if (this.replayPauseAfterOpen) { this.replayPauseAfterOpen = false; this.pauseReplay(); }
    }
    const phase: ReplayPhase = !opened && !this.replayReady ? "starting" : d.state === "paused" ? "paused" : d.state === "finished" ? "finished" : "playing";
    this.amend({
      phase,
      position: d.position ?? mode.position,
      reportedAt: Date.now(),
      sent: d.sent ?? mode.sent,
      message: d.message ?? null,
      warning: d.warning ?? null,
    });
  }

  private onReplayValueFrame(d: ReplayValueMessage): void {
    const mode = this.replayMode;
    if (!mode || d.id !== mode.id) return;
    const shown: TagValueMessage = {
      path: d.path, value: d.value, quality: d.quality, qualityDetail: d.qualityDetail,
      timestamp: d.timestamp, rawValue: d.rawValue, replayed: true,
    };
    // While the opening state is arriving nothing is shown yet: the swap happens once, when all of it is in.
    if (this.replayOpening) { this.replayIncoming.set(d.path, shown); return; }
    this.replayValues.set(d.path, shown);
    if (isLivePath(d.path, this.privatePaths)) return;
    this.valueListeners.get(d.path)?.forEach(fn => fn(shown));
  }

  private onReplayAlarmFrame(d: ReplayAlarmMessage): void {
    const mode = this.replayMode;
    if (!mode || d.id !== mode.id) return;
    const frame: AlarmFrame = d.kind === "snapshot"
      ? { event: "alarm.snapshot", data: { alarms: d.alarms } }
      : { event: `alarm.${d.kind}`, data: d.alarm } as AlarmFrame;
    this.replayAlarms = applyAlarmFrame(this.replayAlarms, frame);
    if (!this.replayOpening) this.dispatchAlarmFrame(frame);
  }

  private notifyListeners(path: string, msg: TagValueMessage): void {
    this.valueListeners.get(path)?.forEach(fn => fn(msg));
  }

  private revertPending(path: string, seq: number): void {
    const entry = this.pendingWrites.get(path);
    if (entry?.seq !== seq) return; // a newer write or server update already took over
    clearTimeout(entry.timer);
    this.pendingWrites.delete(path);
    const shown = this.shownValue(path);
    if (shown) this.notifyListeners(path, shown);
  }

  private handleMessage(msg: { event: string; data?: unknown; message?: string }): void {
    if (msg.event === "pong") { this.answersPings = true; return; }
    if (msg.event === "tag.value" && msg.data) {
      const d = msg.data as TagValueMessage;
      if (d.private) this.privatePaths.add(d.path);
      // Kept up to date even while a replay hides it, so leaving the replay can show it at once.
      this.lastServerValues.set(d.path, d);
      // Server value is authoritative; cancel any pending optimistic state.
      const pending = this.pendingWrites.get(d.path);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingWrites.delete(d.path);
      }
      // In replay, a tag the replay covers shows the recorded value; the live one is not passed on.
      if (this.replayMode && !isLivePath(d.path, this.privatePaths)) return;
      this.notifyListeners(d.path, d);
    } else if (msg.event === "tag.write" && msg.data) {
      const raw = msg.data as string;
      const path = typeof raw === "string" ? raw.match(/tag: (.+)$/)?.[1] : null;
      if (path) {
        const ack = this.writeAcks.get(path);
        if (ack) { clearTimeout(ack.timer); this.writeAcks.delete(path); ack.resolve(); }
      }
    } else if (msg.event === "tag.write.error" && msg.data) {
      const { path, error } = msg.data as { path: string; error: string };
      const ack = this.writeAcks.get(path);
      if (ack) { clearTimeout(ack.timer); this.writeAcks.delete(path); ack.reject(new Error(error)); }
      const pending = this.pendingWrites.get(path);
      if (pending) this.revertPending(path, pending.seq);
    } else if (msg.event === "tag.replay" && msg.data) {
      const d = msg.data as ReplayMessage;
      this.takeReplayAck(d)?.resolve(d);
    } else if (msg.event === "tag.replay.error" && msg.data) {
      const d = msg.data as { path: string; start: number; end: number; error: string };
      this.takeReplayAck(d)?.reject(new Error(d.error));
    } else if (msg.event === "replay.value" && msg.data) {
      const d = msg.data as ReplayValueMessage;
      this.replayValueListeners.forEach(fn => fn(d));
      this.onReplayValueFrame(d);
    } else if (msg.event === "replay.status" && msg.data) {
      const d = msg.data as ReplayStatusMessage;
      this.replayStatusListeners.forEach(fn => fn(d));
      this.onReplayStatusFrame(d);
    } else if (msg.event === "replay.alarm" && msg.data) {
      this.onReplayAlarmFrame(msg.data as ReplayAlarmMessage);
    } else if (msg.event === "tags.changed") {
      const parents = (msg.data as { parents?: unknown } | undefined)?.parents;
      const list = Array.isArray(parents) ? parents.filter((p): p is string => typeof p === "string") : null;
      this.tagTreeListeners.forEach(fn => fn(list));
    } else if (msg.event === "views.changed") {
      this.viewListeners.forEach(fn => fn());
    } else if (msg.event.startsWith("alarm.") && msg.data) {
      // In replay the alarm list is the replayed one; live frames wait for the return to live (a fresh snapshot).
      if (this.replayMode) return;
      this.dispatchAlarmFrame(msg as AlarmFrame);
    } else if (msg.data && typeof msg.data === "object") {
      // Correlated request/response replies (requestId echoed by the gateway).
      const requestId = (msg.data as { requestId?: unknown }).requestId;
      if (typeof requestId === "string") {
        const key = `${msg.event}|${requestId}`;
        const ack = this.requestAcks.get(key);
        if (ack) {
          clearTimeout(ack.timer);
          this.requestAcks.delete(key);
          ack.resolve(msg.data);
        }
      }
    }
  }
}

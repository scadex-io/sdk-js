import { Client } from "./rest.js";
import { WebSocketManager } from "./websocket.js";
import type {
  TagValueMessage,
  ReplayMessage,
  ReplayReadOptions,
  ReplayOptions,
  ReplayValueMessage,
  ReplayStatusMessage,
  ReplayModeState,
  ReplayNotice,
  ReplayBlocked,
  WsState,
  ScreenEventInput,
  ScreenEventResult,
} from "./websocket.js";
import type { SocketLifecycleKind } from "./socket-lifecycle.js";
import type { Alarm, AlarmFrame, AlarmHistoryQuery } from "../types/index.js";

/**
 * Unified SCADEX client — wraps the REST API client and the WebSocket
 * manager into a single object. The WebSocket is an implementation detail;
 * callers never interact with it directly.
 *
 * @example
 * ```ts
 * const client = new ScadexClient("https://gateway.example.com");
 *
 * // Enable verbose request logging while debugging:
 * const client = new ScadexClient("https://gateway.example.com", { debug: true });
 *
 * // In React:
 * <ScadexProvider client={client}>
 *   <App />
 * </ScadexProvider>
 * ```
 */
export class ScadexClient {
  private readonly _rest: Client;
  private readonly _ws: WebSocketManager;
  private readonly _alarms: Client["alarms"];

  /** @param opts.apiKey an API key for the REST calls: see {@link Client}. Live data over /sync needs a browser's signed-in session. */
  constructor(baseUrl: string, opts: { debug?: boolean; apiKey?: string } = {}) {
    this._rest = new Client(baseUrl, opts);
    this._ws = new WebSocketManager();
    this._alarms = this.followReplay(this._rest.alarms);
  }

  /**
   * Alarms as the dashboard is showing them: in a replay, what is outstanding and what happened are the
   * replayed moment's, and acknowledging or shelving is refused like any other change.
   */
  private followReplay(rest: Client["alarms"]): Client["alarms"] {
    const ws = this._ws;
    const refuse = (action: "acknowledge" | "shelve" | "unshelve") => Promise.reject(ws.refuse(action));
    return {
      ...rest,
      active: () => {
        const replayed = ws.getReplayAlarms();
        return replayed ? Promise.resolve<Alarm[]>([...replayed]) : rest.active();
      },
      // Nothing after the replayed moment has happened yet.
      history: (query: AlarmHistoryQuery = {}) => {
        if (!ws.isReplaying()) return rest.history(query);
        const now = ws.now();
        return rest.history({ ...query, to: Math.min(query.to ?? now, now) });
      },
      acknowledge: (id, occurrenceId) => ws.isReplaying() ? refuse("acknowledge") : rest.acknowledge(id, occurrenceId),
      shelve: (id, durationMs) => ws.isReplaying() ? refuse("shelve") : rest.shelve(id, durationMs),
      unshelve: id => ws.isReplaying() ? refuse("unshelve") : rest.unshelve(id),
    };
  }

  // ── REST delegates ────────────────────────────────────────────────────────

  get tags()        { return this._rest.tags; }
  /** Tag providers: named sets of tags ([Plant]Area.Tank). */
  get tagProviders() { return this._rest.tagProviders; }
  get modules()     { return this._rest.modules; }
  /** What running modules put in the dashboard: their navigation and the address of the script that draws their pages. */
  get moduleUi()    { return this._rest.moduleUi; }
  /** What each module has cost the gateway: exact counts, and CPU and allocated memory attributed to the module's code. */
  moduleUsage() { return this._rest.moduleUsage(); }
  /** A module's own routes (`/api/v1/modules/{id}/...`) as the signed-in person. */
  moduleApi(moduleId: string) { return this._rest.moduleApi(moduleId); }
  /** The documents the gateway keeps for a module. */
  moduleDocuments(moduleId: string) { return this._rest.moduleDocuments(moduleId); }
  /** The files the gateway keeps for a module. */
  moduleAssets(moduleId: string) { return this._rest.moduleAssets(moduleId); }
  get alarms()      { return this._alarms; }
  get historian()   { return this._rest.historian; }
  get history()     { return this._rest.history; }
  get cron()        { return this._rest.cron; }
  get mqttBroker()  { return this._rest.mqttBroker; }
  get modbusServer() { return this._rest.modbusServer; }
  get drivers()     { return this._rest.drivers; }
  get opc()         { return this._rest.opc; }
  get mqtt()        { return this._rest.mqtt; }
  get users()       { return this._rest.users; }
  get roles()       { return this._rest.roles; }
  /** Being signed in as another person: stop, and the log of who did. */
  get impersonation() { return this._rest.impersonation; }
  /** Who is asking, the roles it holds and the capabilities they add up to. */
  whoami() { return this._rest.whoami(); }
  get audit()       { return this._rest.audit; }
  get logs()        { return this._rest.logs; }
  get diagnostics() { return this._rest.diagnostics; }
  get apiKeys()     { return this._rest.apiKeys; }
  get identityProviders() { return this._rest.identityProviders; }
  get databases() { return this._rest.databases; }
  get clients() { return this._rest.clients; }
  get storage() { return this._rest.storage; }
  get loginProviders() { return this._rest.loginProviders; }
  get reports()     { return this._rest.reports; }
  get dashboards()  { return this._rest.dashboards; }
  get queries()     { return this._rest.queries; }
  get callHome()    { return this._rest.callHome; }
  get licensing()   { return this._rest.licensing; }
  get licensingService() { return this._rest.licensingService; }
  get eventStreams() { return this._rest.eventStreams; }
  get alarmPipelines() { return this._rest.alarmPipelines; }
  get restore()     { return this._rest.restore; }
  /** Automatic backups: the schedule, where copies are sent, and the runs (admins only). */
  get backupSchedule() { return this._rest.backupSchedule; }
  get versionControl() { return this._rest.versionControl; }
  get scriptConsole() { return this._rest.scriptConsole; }
  get views()       { return this._rest.views; }
  /** @deprecated Use `views` instead. */
  get screens()     { return this._rest.views; }
  get udt()         { return this._rest.udt; }
  get prefs()       { return this._rest.prefs; }
  get appSettings() { return this._rest.appSettings; }
  get startScreens() { return this._rest.startScreens; }
  get admin()       { return this._rest.admin; }
  get status()      { return this._rest.status; }

  // ── WebSocket delegates ───────────────────────────────────────────────────

  /**
   * Subscribe to live value updates for a tag path.
   * Returns an unsubscribe function.
   */
  subscribe(path: string, handler: (msg: TagValueMessage) => void): () => void {
    return this._ws.subscribe(path, handler);
  }

  /**
   * Write a value to a tag over WebSocket.
   */
  write(path: string, value: unknown): Promise<void> {
    return this._ws.write(path, value);
  }

  /**
   * Fetch historical values for a tag. Pass `{ resolution: "chart" }` to have the gateway reduce a long range to what a
   * chart can show (see `WebSocketManager.replay`).
   */
  replay(
    path: string,
    start: number,
    end: number,
    maxPoints = 1000,
    options: ReplayReadOptions = {},
  ): Promise<ReplayMessage> {
    return this._ws.replay(path, start, end, maxPoints, options);
  }

  /**
   * Puts this client in replay mode and starts replaying; see `WebSocketManager.startReplay`. Until
   * `stopReplay`, `subscribe` and `subscribeAlarms` deliver the replayed past, and nothing can be written.
   */
  startReplay(options: ReplayOptions): string { return this._ws.startReplay(options); }
  pauseReplay(): void { this._ws.pauseReplay(); }
  resumeReplay(): void { this._ws.resumeReplay(); }
  /** Back to live. */
  stopReplay(): void { this._ws.stopReplay(); }
  /** The replay this client is in, or null when live. */
  getReplay(): ReplayModeState | null { return this._ws.getReplay(); }
  isReplaying(): boolean { return this._ws.isReplaying(); }
  /** The time being shown: the replay's position while one is on, otherwise the present. */
  now(): number { return this._ws.now(); }
  /** Called whenever the replay mode changes, including each report of its position. */
  onReplayChange(handler: (state: ReplayModeState | null) => void): () => void { return this._ws.onReplayChange(handler); }
  /** The gateway refused or stopped a replay, or one was resumed after a reconnect. */
  onReplayNotice(handler: (notice: ReplayNotice) => void): () => void { return this._ws.onReplayNotice(handler); }
  /** Called when a write, screen script or alarm action is refused because a replay is on. */
  onReplayBlocked(handler: (blocked: ReplayBlocked) => void): () => void { return this._ws.onReplayBlocked(handler); }
  /** Every raw `replay.value` frame, including those of a replay started with `startReplay`. */
  onReplayValue(handler: (msg: ReplayValueMessage) => void): () => void { return this._ws.onReplayValue(handler); }
  onReplayStatus(handler: (msg: ReplayStatusMessage) => void): () => void { return this._ws.onReplayStatus(handler); }

  /**
   * Live alarm.* frames, beginning with an alarm.snapshot of what's outstanding.
   * Returns an unsubscribe function.
   */
  subscribeAlarms(handler: (frame: AlarmFrame) => void): () => void {
    return this._ws.subscribeAlarms(handler);
  }

  /**
   * Told when the tag tree changes, by anyone: `parents` names the folders whose children changed ("" is the root),
   * `null` means reload everything shown. Returns an unsubscribe function.
   */
  onTagsChanged(handler: (parents: string[] | null) => void): () => void {
    return this._ws.onTagsChanged(handler);
  }

  /**
   * Told when a view is made, saved, moved, published or removed, by anyone, and after a reconnect. It names nothing: ask
   * again for what is shown. A gateway older than this never says so. Returns an unsubscribe function.
   */
  onViewsChanged(handler: () => void): () => void {
    return this._ws.onViewsChanged(handler);
  }

  /**
   * Run a stored screen event script on the gateway. Only addresses the
   * script (screen/component/event); the source never leaves the server.
   */
  screenEvent(input: ScreenEventInput): Promise<ScreenEventResult> {
    return this._ws.screenEvent(input);
  }

  /** Current WebSocket connection state. */
  /**
   * When the gateway was last heard on the live connection, in Unix milliseconds, or null while nothing has been heard yet. After a drop this is
   * when the values on screen were last known to be live, which can be some seconds before the drop was noticed.
   */
  getLastHeard(): number | null { return this._ws.getLastHeard(); }

  getConnectionState(): WsState {
    return this._ws.getState();
  }

  /** One step finer than {@link getConnectionState}: idle, connecting, open, failing, reconnecting or closed (stopped by `_stop`). */
  getConnectionLifecycle(): SocketLifecycleKind {
    return this._ws.getLifecycle();
  }

  /** Whether the WebSocket is currently open. */
  isConnected(): boolean {
    return this._ws.isConnected();
  }

  /** Whether an optimistic write is in-flight for the given path. */
  isWriting(path: string): boolean {
    return this._ws.isWriting(path);
  }

  /**
   * Register a listener for connection state changes.
   * Returns an unsubscribe function.
   */
  onConnectionStateChange(fn: (state: WsState) => void): () => void {
    return this._ws.onStateChange(fn);
  }

  // ── Provider lifecycle (internal) ─────────────────────────────────────────

  /** @internal — called by ScadexProvider on mount. */
  _start(): void  { this._ws.resume(); }

  /** @internal — called by ScadexProvider on unmount. */
  _stop(): void   { this._ws.disconnect(); }

  /** Drops the live socket (or the wait before the next retry) and connects again at once. */
  reconnect(): void { this._ws.disconnect(); this._ws.resume(); }
}

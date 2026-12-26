/**
 * Core domain types for SCADEX Gateway
 * These types are shared between backend API and frontend SDK
 */

// ── Tag sub-table field groups ─────────────────────────────────────────────
import type { Role } from "../core/roles.js";
import type { RoleRef } from "./permissions.js";


export interface TagOpcuaFields {
  serverId: string | null;
  nodeId: string | null;
  opcServer?: { id: string; name: string } | null;
}

export interface TagMqttFields {
  mqttServerId: string | null;
  topic: string | null;
  payloadFormat: string | null;
  mqttServer?: { id: string; name: string } | null;
}

export interface TagDerivedFields {
  sourceTag: string | null;
  property: string | null;
  /** The tag is one bit of the source's whole-number value (0 is the lowest): true while it is 1. */
  sourceBit?: number | null;
}

export interface TagMemoryFields {
  memoryStartValue: string | null;
  memoryValue: string | null;
  scope: 'gateway' | 'user' | 'session' | null;
}

export interface TagExpressionFields {
  expression: string | null;
}

export interface TagBinding {
  moduleId: string;
  instanceId: string | null;
  configuration: Record<string, unknown>;
}

// ── Tag ───────────────────────────────────────────────────────────────────

/** Fields shared across every tag kind. */
/** The tree a row is in: a provider's tags, or its types (type folders and the types themselves). */
export type TagTree = "tags" | "types";

/** A row of the short list of tags (`tags.index()`): enough to complete, find and check a tag's path. */
export interface TagIndexRow {
  path: string;
  /** As {@link Tag.kind}: a folder, a memory tag, a driver's, an instance of a type and so on. */
  kind: string;
  dataType?: number | null;
  /** Which of its provider's trees it is in. */
  tree: TagTree;
}

export interface TagBase {
  id: string;
  path: string;
  /**
   * The provider's tree the row is in. A type and a tag may share a path (`[default]Motor`): this tells them apart. The gateway
   * lists both trees unless asked for one. Absent (a row made here, or from an older gateway) means a tag: test for `"types"`.
   */
  tree?: TagTree;
  name: string;
  parentPath: string | null;
  kind: string;
  enabled: boolean;
  dataType?: number | null;
  udtInstanceId?: string | null;
  udtMemberKey?: string | null;
  udtRootMemberKey?: string | null;
  /** On a group: the member that holds its whole structure as one value, which the group's other members read fields from. */
  udtDocumentKey?: string | null;
  overrides?: string | null;
  meta?: { tooltip: string; documentation: string } | null;
  numeric?: TagNumericConfig | null;
  /** What is stored of this tag's history and how. Null: the tag follows the gateway's default (see `HistorySettings`). */
  history?: TagHistoryConfig | null;
  binding?: TagBinding | null;
}

export type OpcuaTag      = TagBase & { kind: 'opcua';      opcua:      TagOpcuaFields      };
export type MqttTag       = TagBase & { kind: 'mqtt';       mqtt:       TagMqttFields       };
export type DerivedTag    = TagBase & { kind: 'derived';    derived:    TagDerivedFields    };
export type MemoryTag     = TagBase & { kind: 'memory';     memory:     TagMemoryFields     };
export type ExpressionTag = TagBase & { kind: 'expression'; expression: TagExpressionFields };
export type ExternalTag   = TagBase & { kind: 'external';   binding: TagBinding };
export type StructuralTag = TagBase & { kind: 'folder' | 'udt-type' | 'udt' };

/** Discriminated union — narrow by `kind` to access the relevant sub-table. */
export type Tag = OpcuaTag | MqttTag | DerivedTag | MemoryTag | ExpressionTag | ExternalTag | StructuralTag;

/** Value scaling / units / format config (the TagNumeric row). `scaleMode`
 *  selects the transform; the remaining fields parameterize it. */
export type ScaleMode =
  | "off"
  | "linear"
  | "squareRoot"
  | "exponentialFilter"
  | "bitInversion"
  | "map";

export interface TagNumericConfig {
  engUnit: string;
  formatString: string;
  // Scaling fields are optional: the gateway returns the full row, but some
  // client call sites construct a units-only partial.
  scaleMode?: ScaleMode;
  rawLow?: number;
  rawHigh?: number;
  engLowLim?: number;
  engHighLim?: number;
  engLimitMode?: "noClamp" | "clamp";
  scaleFactor?: number;
  bitCount?: number | null;
  /** JSON-encoded array of { raw, scaled } pairs for `map` mode. */
  scaleMap?: string;
  deadbandMode?: string;
  deadband?: number;
}

export interface OpcuaServer {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
}

export interface OpcUaBrowseNode {
  name: string;
  nodeId: string;
  nodeClass: number; // 1=Object, 2=Variable, 4=Method, 8=ObjectType, …
}

export interface OpcUaBrowseResult {
  statusCode: string;
  nodes: OpcUaBrowseNode[];
}

export interface OpcUaNodeValue {
  value: unknown;
  dataType: string;
  quality: string;
}

export interface OpcUaTypeRef {
  name: string | null;
  nodeId: string | null;
}

export interface OpcConvertToUdtDto {
  nodeId: string;
  typePath: string;
}

export interface OpcConvertToUdtResult {
  typeId: string;
  typePath: string;
  /** True when the type was made from the fields of one structured variable instead of from child variables. */
  fromStructure?: boolean;
  /** Fields a structure had that the type leaves out. */
  skipped?: string[];
}

export interface MqttTopicEntry {
  topic: string;
  value: string;
  retained: boolean;
  source: 'configured' | 'autoScan' | 'scan';
}

/** The MQTT version a connection speaks. Brokers made on NATS, and some older ones, speak 3.1.1 only. */
export type MqttProtocolVersion = "5.0" | "3.1.1";

export interface MqttServer {
  id: string;
  name: string;
  url: string;
  username?: string | null;
  password?: string | null;
  clientId?: string | null;
  qos: number;
  enabled: boolean;
  protocolVersion?: MqttProtocolVersion;
  /** Connect over TLS without checking the broker's certificate, for a self-signed one. */
  trustAnyCertificate?: boolean;
  /** The module that keeps this connection, when one does. Such a connection can be switched off and on, and nothing else. */
  managedBy?: string | null;
}

export type DriverConfigurationFieldType = "Text" | "Secret" | "Number" | "Boolean" | "Select";

export interface DriverConfigurationOption {
  value: string;
  label: string;
}

export interface DriverConfigurationField {
  key: string;
  label: string;
  type: DriverConfigurationFieldType;
  required: boolean;
  placeholder?: string | null;
  defaultValue?: string | null;
  help?: string | null;
  options?: DriverConfigurationOption[] | null;
}

export interface DriverExperienceDescriptor {
  connectionLabel: string;
  connectionLabelPlural: string;
  connectionFields: DriverConfigurationField[];
  rootBrowseId?: string | null;
  /**
   * The fields of a tag's binding, for a driver whose addresses a person types instead of browsing (a Modbus register).
   * Each field's `key` is a key of the binding document. Absent or empty for a driver whose bindings come from browsing.
   */
  bindingFields?: DriverConfigurationField[];
  /** What to ask once before tags are made from ticked values while browsing (a data type for each); the answers go to discovery as options, by key. */
  discoverFields?: DriverConfigurationField[];
}

export type ModuleState =
  | "starting" | "running" | "stopping" | "stopped" | "failed" | "disabled"
  | "incompatible" | "unlicensed" | "unsigned" | "tampered";

export type ModuleLogLevel = "trace" | "debug" | "information" | "warning" | "error" | "critical";

/** One line of a module's own log. `host` lines are what the gateway did to the module, such as starting it. */
export interface ModuleLogEntry {
  /** Increases within one module's log, for paging and for resuming a live feed. */
  id: number;
  at: string;
  /** Trace | Debug | Information | Warning | Error | Critical */
  level: string;
  instance: string | null;
  message: string;
  exception: string | null;
  source: "module" | "host";
}

export interface ModuleLogPage {
  /** Newest first. */
  entries: ModuleLogEntry[];
  /** Pass as `before` for the next, older page. Null when this was the last. */
  nextBefore: number | null;
  level: string;
}

export interface ModuleLogQuery {
  level?: ModuleLogLevel;
  search?: string;
  instance?: string;
  before?: number;
  after?: number;
  limit?: number;
}

export interface ModuleInstallResult {
  module: GatewayModule;
  /** The version this one replaced, when it replaced one. */
  replacedVersion: string | null;
}

export interface ModuleRemoveResult {
  id: string;
  purgedData: boolean;
  /** Tags that were bound to the module and are kept, marked bad. */
  tagsStillBound: number;
  /** A built-in module with the same id took over again. */
  restoredBuiltIn: boolean;
  module: GatewayModule | null;
}

export interface GatewayModuleEndpoint {
  method: string;
  pattern: string;
  name: string;
}

export interface GatewayModule {
  id: string;
  name: string;
  version: string;
  vendor: string;
  /** SPDX expression, or a LicenseRef for proprietary terms. */
  license: string;
  sdkVersion: string;
  requiresLicense: boolean;
  /** The licence bundle it belongs to, when it declares one (a licence that names the bundle covers it). */
  bundle?: string | null;
  /** Whether it also runs while the gateway is in its trial. Only meaningful when it needs a licence. */
  runsInTrial?: boolean;
  /** Set when a valid signed grant is installed. */
  licensedTo?: string | null;
  licenseExpiresAt?: string | null;
  /** "unknown" for a module that was disabled or could not load. */
  kind: string;
  technology?: string | null;
  driver?: DriverExperienceDescriptor | null;
  description: string;
  capabilities: string[];
  /**
   * starting | running | stopping | stopped (an operator stopped it, and it stays stopped after a restart) |
   * failed (see `error`) | disabled (switched off in the gateway's configuration) |
   * incompatible | unlicensed | unsigned | tampered (a package that was refused)
   */
  state: ModuleState;
  error?: string | null;
  endpoints: GatewayModuleEndpoint[];
  /** What the module puts in the dashboard, as its `module.json` declares it. Null when it declares nothing. */
  ui?: {
    /** The script that draws its pages, or null when it declares no pages. */
    entry: string | null;
    sections: { id: string; title: string; placement: "build" | "view" | "modules" | "foot"; into: string | null; role: string; pages: number }[];
  } | null;
  /** Who may read and who may write what the gateway keeps for the module (its documents and assets), through the API. */
  access?: { read: string; write: string };
  /** Where it came from: part of the gateway's image, or installed afterwards. */
  origin: "built-in" | "installed";
  /** False once an operator stopped it: it stays stopped when the gateway restarts. */
  enabled: boolean;
  /** Switched off in the gateway's configuration, which can't be undone from here. */
  lockedByConfiguration: boolean;
  /** Built-in modules can be stopped but not removed. */
  removable: boolean;
  startedAt: string | null;
  stateChangedAt: string | null;
  restarts: number;
  log: {
    /** What the module's own log keeps: Trace … Critical. */
    level: string;
    warnings: number;
    errors: number;
    lastError: { at: string; message: string } | null;
  };
  /** Set when the module consumes the value stream. */
  valueConsumer?: {
    position: number;
    streamHead: number;
    lag: number;
    lastDeliveredAt: string | null;
    lastError: string | null;
  } | null;
}

/** A connection's live state, from a driver module's /status endpoint. */
export interface DriverConnectionStatus {
  id: string;
  connected: boolean;
  tagCount: number;
  topicCount?: number;
  /** Samples discarded because the gateway couldn't keep up. */
  droppedSamples?: number;
  lastMessageAt?: string | null;
  error?: string | null;
}

export interface DriverConnection {
  id: string;
  name: string;
  enabled: boolean;
  configuration: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface DriverConnectionInput {
  name: string;
  enabled?: boolean;
  configuration: Record<string, unknown>;
}

export interface DriverConnectionUpdate {
  name?: string;
  enabled?: boolean;
  configuration?: Record<string, unknown>;
}

export interface DriverConnectionTestResult {
  success: boolean;
  status: string;
  message?: string | null;
  latencyMs?: number | null;
}

export interface DriverBrowseItem {
  id: string;
  label: string;
  kind: string;
  hasChildren: boolean;
  dataType?: number | null;
  binding: Record<string, unknown>;
  metadata?: Record<string, string> | null;
}

export interface DriverBrowseResult {
  status: string;
  items: DriverBrowseItem[];
  message?: string | null;
  continuationToken?: string | null;
}

export interface DriverTagProposal {
  sourceId: string;
  suggestedPath: string;
  kind: string;
  dataType?: number | null;
  binding: Record<string, unknown>;
  metadata?: Record<string, string> | null;
}

/** What became of one proposal in drivers.createTagsSettled: the tag made, or the error the gateway gave. */
export type DriverTagCreated =
  | { proposal: DriverTagProposal; ok: true; tag: Tag }
  | { proposal: DriverTagProposal; ok: false; error: unknown };

export interface DriverLinkedTag {
  tagId: string;
  path: string;
  name: string;
  enabled: boolean;
  binding: Record<string, unknown>;
}

/**
 * What a driver whose connections are pushed to (a Telegraf agent) gives for setting up the other end, from
 * `GET /connections/{id}/setup`, for a driver that lists the `setup-snippet` capability. `{origin}` in `text` stands for the
 * address the gateway is reached at, which only the caller knows.
 */
export interface DriverSetup {
  title: string;
  language: string;
  text: string;
}

export interface User {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** The roles this person holds. What they may do is worked out from the rules of all of them. */
  roles: RoleRef[];
  /** The compatibility tier those roles add up to (`viewer` to `admin`), or null when they hold less than `viewer`. */
  role: Role | null;
  createdAt: string;
}

/** One attempt to change a tag's value. `pending` means the gateway never learned the result. */
export interface ApiKey {
  id: string;
  name: string;
  /** The first characters of the secret, to recognise a key by. */
  prefix: string;
  /** What the key may do: the roles it holds. A capability that needs a person (`personOnly`) does nothing for a key. */
  roles: RoleRef[];
  /** The compatibility tier those roles add up to, or null when they hold less than `viewer`. */
  role: Role | null;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

/** Returned once, at creation. The secret can't be read again. */
export interface CreatedApiKey extends ApiKey {
  secret: string;
}

export interface ScriptConsoleResult {
  ok: boolean;
  /** True when the script finished without returning anything. */
  undefined: boolean;
  value: unknown;
  error: string | null;
  /** Whether this was a dry run, which changes nothing. */
  dryRun: boolean;
  /** A dry run: what the script asked to write. Nothing was written. */
  wouldWrite: { path: string; value: unknown }[];
  /** A real run: each write, in order, and whether the tag took it. */
  written: { path: string; value: unknown; accepted: boolean; error: string | null }[];
  /** A dry run: the changing system.* calls that were reported instead of made (acknowledging, shelving, database updates). */
  skipped: string[];
  /** What the script logged with console.*. */
  logs: { level: "log" | "info" | "warn" | "error" | "debug"; message: string }[];
  millis: number;
}

export interface AlarmPipeline {
  id: string;
  name: string;
  enabled: boolean;
  /** Which change to an alarm sends a message. */
  trigger: "active" | "acknowledged" | "cleared";
  /** Alarms below this severity are ignored. */
  minSeverity: number;
  /** For the active trigger, only sends if the alarm is still active after this wait. */
  delaySeconds: number;
  webhookUrl: string;
  createdAt: string;
}

export type AlarmPipelineInput = Pick<AlarmPipeline, "name" | "trigger" | "webhookUrl"> & Partial<Pick<AlarmPipeline, "enabled" | "minSeverity" | "delaySeconds">>;

export interface AlarmPipelineDelivery {
  id: number;
  at: string;
  pipelineId: string;
  pipelineName: string;
  alarmName: string;
  tagPath: string;
  event: string;
  status: "sent" | "failed" | "skipped";
  detail: string | null;
}

export interface Report {
  id: string;
  name: string;
  description: string;
  tagPaths: string[];
  /** How far back from now the report looks. */
  windowHours: number;
  /** How long each row of the report covers. */
  intervalMinutes: number;
  createdAt: string;
  updatedAt: string;
}

export type ReportInput = Pick<Report, "name" | "tagPaths" | "windowHours" | "intervalMinutes"> & Partial<Pick<Report, "description">>;

/** Someone else who has the same screen open in the editor. */
export interface ScreenEditor {
  userId: string;
  name: string;
}

/** An outside service people can sign in with. The client secret is never returned, only whether one is saved. */
export interface IdentityProvider {
  id: string;
  name: string;
  issuer: string;
  clientId: string;
  hasSecret: boolean;
  scopes: string;
  /** The roles (ids) a first-time sign-in gets. Never one that allows a sensitive capability. */
  defaultRoles: string[];
  /** The tier those roles add up to. Read-only: send `defaultRoles`. */
  defaultRole: Role | null;
  allowedDomains: string[];
  linkExistingAccounts: boolean;
  enabled: boolean;
  /** The address to register with the provider. */
  redirectUri: string;
  createdAt: string;
}

export interface IdentityProviderInput {
  name: string;
  issuer: string;
  clientId: string;
  /** Leave out or blank when editing to keep the saved secret. */
  clientSecret?: string;
  scopes?: string;
  /** Role ids. Leave out to keep the saved ones; a new provider with none starts with `viewer` if that role exists. */
  defaultRoles?: string[];
  allowedDomains?: string[];
  linkExistingAccounts?: boolean;
  enabled?: boolean;
}

export interface GatewayDiagnostics {
  memoryBytes: number;
  managedHeapBytes: number;
  cpuSeconds: number;
  threadCount: number;
  busyPoolThreads: number;
  processorCount: number;
  runtime: string;
  os: string;
}

/** What is wrong with the gateway's event store now; gone once it is no longer so (replay-short: after a restart with more room). */
export interface EventStoreProblem {
  kind: "not-answering" | "refusing" | "disk-low" | "replay-short";
  title: string;
  detail: string;
}

/** `GET /api/v1/runtime/health` as a signed-in caller reads it. */
export interface RuntimeHealth {
  status: "healthy" | "unavailable";
  eventBackbone?: {
    connected: boolean;
    lastError: string | null;
    problem: EventStoreProblem | null;
  };
}

export interface GatewayLogEntry {
  id: number;
  at: string;
  /** Information | Warning | Error | Critical */
  level: string;
  category: string;
  message: string;
}

export interface TagWriteAuditEntry {
  id: number;
  at: string;
  principalId: string;
  principalName: string | null;
  principalEmail: string | null;
  operation: "write" | "publish";
  tagId: string | null;
  tagPath: string;
  moduleId: string | null;
  value: string | null;
  correlationId: string | null;
  /** Which script wrote: `script:<name>`, `view:<view › component › event>` or `console`; null when no script did. */
  origin: string | null;
  outcome: "pending" | "accepted" | "rejected" | "failed";
  error: string | null;
  completedAt: string | null;
}

/** One open live connection (/sync): a dashboard tab, a page of your own on the SDK, or a script with a key. Admins only. */
export interface GatewayClient {
  id: string;
  principalId: string;
  authKind: "session" | "apiKey";
  /** The user's name, or the API key's. */
  name: string | null;
  email: string | null;
  role: string | null;
  /** As the reverse proxy reports it. */
  remoteAddress: string | null;
  userAgent: string | null;
  origin: string | null;
  /** The site it came in through, such as app.scadex.io. */
  host: string | null;
  connectedAt: string;
  subscriptions: number;
  messagesIn: number;
  messagesOut: number;
  bytesIn: number;
  bytesOut: number;
  writes: number;
  writesRefused: number;
  /** Frames thrown away because the client read too slowly. */
  dropped: number;
  queuedChars: number;
  alarms: boolean;
  replay: boolean;
  lastIn: string | null;
  lastOut: string | null;
}

/** One tag a live connection subscribes to, and how many values the gateway has sent it for that tag. */
export interface GatewayClientSubscription {
  path: string;
  since: string;
  updates: number;
  lastUpdate: string | null;
}

/** postgres, sqlserver and mysql speak SQL; influxdb is reached over HTTP and is used by event streams. */
export type DatabaseEngineId = "postgres" | "sqlserver" | "mysql" | "influxdb";

export interface DatabaseEngineInfo {
  id: DatabaseEngineId;
  label: string;
  defaultPort: number;
  /** False for InfluxDB: named queries, dashboards, scripts and the audit log's storage take only SQL servers. */
  isSql: boolean;
}

/** What the gateway last saw of a database: connected, faulted, connecting (not checked yet) or disabled. */
export interface DatabaseStatus {
  state: "connected" | "faulted" | "connecting" | "disabled";
  error: string | null;
  checkedAt: string | null;
  latencyMs: number | null;
  serverVersion: string | null;
}

/** An outside database the gateway connects to (admins only). The password is never sent back. */
export interface DatabaseConnection {
  id: string;
  name: string;
  engine: DatabaseEngineId;
  host: string;
  port: number;
  /** The database on the server; for InfluxDB, the default bucket. */
  database: string;
  /** Empty for InfluxDB. */
  username: string;
  /** InfluxDB only: http or https. */
  scheme: "http" | "https";
  /** InfluxDB only: the organization (its name or id) the bucket belongs to. */
  organization: string;
  /** Whether a password is saved (for InfluxDB, whether an API token is). */
  hasPassword: boolean;
  /** Extra connection string settings, such as "SSL Mode=Require". Not used by InfluxDB. */
  options: string;
  enabled: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
  /** What uses it, such as "Audit log" or "Event stream plant history". It can't be removed while this is not empty. */
  usedFor: string[];
  status: DatabaseStatus;
  /** Queries the gateway sent it in the last whole second and the last 60 seconds (its half-minute check not counted). */
  queries: { perSecond: number; perMinute: number };
}

export interface DatabaseConnectionInput {
  name: string;
  engine: DatabaseEngineId;
  host: string;
  port?: number;
  /** The database; for InfluxDB, the default bucket. */
  database: string;
  /** Required for SQL servers; InfluxDB signs in with a token and ignores it. */
  username?: string;
  /** InfluxDB only: http (the default) or https. */
  scheme?: "http" | "https";
  /** InfluxDB only: required. */
  organization?: string;
  /** Blank on an edit keeps the saved password. For InfluxDB this is the API token, required when the connection is made. */
  password?: string;
  options?: string;
  enabled?: boolean;
  description?: string;
}

/** Where one kind of record is kept: the gateway's own database (connectionId null) or an outside one. */
export interface StorageRoute {
  kind: "audit";
  label: string;
  connectionId: string | null;
  connectionName: string | null;
  updatedAt: string | null;
  /** How copying to the outside database is going; null while it is kept on the gateway. */
  forwarding: { waiting: number; lastCopiedAt: string | null; error: string | null; errorAt: string | null } | null;
}

/** `visual`: components on a canvas, drawn in the designer. `code`: React, in source files. */
export type ViewType = "visual" | "code";

/** What operators run of a code view. */
export interface ViewLive {
  version: number;
  hash: string;
  publishedBy: string;
  publishedAt: string;
  /** Whether operators run what the draft holds now. False means there are changes that are not published. */
  current: boolean;
}

/** A published code view: the compiled code, its stylesheet and the settings it was published with. */
export interface ViewRelease {
  viewId: string;
  version: number;
  name: string;
  meta: string;
  api: number;
  code: string;
  css: string;
  hash: string;
  publishedAt: string;
  publishedBy: string;
}

/**
 * A view: what operators look at. Both types have a name, a folder, a description and a `meta` (what it is used as, its parameters,
 * its size). A visual view's content is `components`; a code view's is `files`.
 */
export interface Screen {
  id: string;
  /** Absent only from a gateway older than code views, where every view is visual. */
  type?: ViewType;
  name: string;
  description: string;
  /** Subfolder path within project/screens/ (forward slashes). Empty string = root. */
  folder?: string;
  meta: string;
  updatedAt: string;
  _count?: { components?: number; files?: number };
  components?: unknown[];
  /** Code views: the source by path. Only with a single view, and only for someone who writes code. */
  files?: Record<string, string>;
  /** Code views: the version of `@scadex.io/view` the draft is written against. */
  api?: number | null;
  /** Code views: what operators run, or null while nothing is published. */
  live?: ViewLive | null;
  /** Set for a page of the project UI, which is listed as a view of its own: its file and its address within the UI. */
  page?: { route: string; file: string; hidden: boolean; label: string; order: number };
  /** The project UI and code views, for whoever writes code, once something is live: the files that publishing would change. */
  changed?: string[];
}

export type View = Screen;

/** A view that is on a screen right now. */
export interface OpenView {
  viewId: string;
  /** Pages that show it: tabs, and stations that show nothing else. */
  screens: number;
  /** Who is signed in there, each once. */
  people: string[];
}

/** Payload row for PUT /screens/:id/components. */
export interface ScreenComponentPayload {
  id?: string;
  /** Client-stable id — survives the server's delete+reinsert save cycle. */
  localId?: string;
  /** localId of the parent container; null = child of the screen root. */
  parentLocalId?: string | null;
  type: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  locked?: boolean;
  name?: string | null;
  config: string | Record<string, unknown>;
  /** Layout JSON (units, % coords, flex item config) — opaque to the server. */
  layout?: string | Record<string, unknown>;
}

export interface ConnectionTagEntry {
  tagId: string;
  tagPath: string;
  tagName: string;
  parentPath: string | null;
  enabled: boolean;
  nodeId?: string | null;
  topic?: string | null;
  payloadFormat?: string | null;
  isUdtMember: boolean;
  udtInstancePath: string | null;
}

export interface OpcuaServerStatus {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  connected: boolean;
  tagCount: number;
}

export interface MqttServerStatus {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  connected: boolean;
  topicCount: number;
  tagCount: number;
}

export interface GatewayStatus {
  opc: OpcuaServerStatus[];
  mqtt: MqttServerStatus[];
}

export interface UdtParameter {
  name: string;
  dataType: string;
  defaultValue: string;
}

/**
 * An alarm template on a UDT type member, inherited by every instance's member
 * tag. name, setpoint and deadband may hold {Param} references, resolved per
 * instance. A member tag's overrides either change single fields of single
 * alarms ("alarmOverrides": { "<the type's name for the alarm>": { severity: 200 } },
 * the rest still follows the type), or carry an "alarms" key that replaces the
 * whole list for that instance, which then wins.
 */
export interface UdtAlarmConfig {
  name: string;
  enabled?: boolean;
  /** 1 (least) to 1000 (most). Defaults to 500. */
  severity?: number;
  condition: AlarmCondition;
  /** A number, or a string holding a {Param} reference. */
  setpoint: number | string;
  deadband?: number | string;
  onDelayMs?: number;
}

export interface UdtMember {
  memberPath: string;
  kind: string;
  nodeId?: string;
  dataType?: number | null;
  sourceTag?: string;
  property?: string;
  /** A derived member that is one bit of its source (0 is the lowest). */
  sourceBit?: number;
  expression?: string;
  memoryStartValue?: string;
  serverRef?: string;
  mqttServerRef?: string;
  topic?: string;
  payloadFormat?: string;
  engUnit?: string;
  formatString?: string;
  scaleMode?: ScaleMode;
  rawLow?: number;
  rawHigh?: number;
  engLowLim?: number;
  engHighLim?: number;
  engLimitMode?: "noClamp" | "clamp";
  scaleFactor?: number;
  bitCount?: number | null;
  scaleMap?: string;
  deadbandMode?: string;
  deadband?: number;
  /** What every instance stores of this member's history. Null: the member follows the gateway's default. */
  history?: TagHistoryConfig | null;
  tooltip?: string;
  documentation?: string;
  enabled?: boolean;
  typeRef?: string | null;
  /** Parameter values for nested-type members (kind="udt"). Keys are param names; values may be literals or {Param} references. */
  memberParams?: Record<string, string> | null;
  producerModuleId?: string | null;
  producerInstanceRef?: string | null;
  binding?: Record<string, string> | null;
  /** Alarm templates every instance inherits for this member. */
  alarms?: UdtAlarmConfig[] | null;
  /**
   * On a type that extends another: a sparse patch of the member at this path in the parent type, holding only the
   * fields this type changes. When set, every other field of the row is ignored. Uses the same names as a member
   * (nodeId, serverRef, topic, ...), so moving one node leaves the parent's server, scaling and alarms standing.
   */
  overrides?: UdtMemberOverrides | null;
  /** In a type's `effectiveMembers`: the path of the type that defines the member. */
  fromTypePath?: string | null;
}

/** What a type that extends another may change about an inherited member. */
export type UdtMemberOverrides = Partial<Omit<UdtMember, "memberPath" | "typeRef" | "memberParams" | "overrides" | "fromTypePath">>;

export interface UdtType {
  id: string;
  /** `[P]X` in its provider's types tree (`[system]X` for the ones that come with Scadex), as stored, shown and typed. */
  path: string;
  name: string;
  /** The provider the type belongs to ("system" for the built-in ones). */
  provider?: string;
  documentation?: string;
  /** Comes with Scadex: the same on every gateway, and not for anyone to change, move or delete. Use it, or extend it. */
  builtIn?: boolean;
  rootMemberKey?: string | null;
  /**
   * Off turns off every tag of every instance of this type, and of instances nested inside one. Each member's own default and
   * each instance's override come back when it is turned on. A type that extends this one has its own switch. Absent means on.
   */
  enabled?: boolean;
  /** The type this one extends. */
  parentTypeId?: string | null;
  parentTypePath?: string | null;
  /** The type's own parameters and members. For a type that extends another, `effective*` also hold what it inherits. */
  parameters: UdtParameter[];
  members: UdtMember[];
  /** Present only on a type that extends another: its parameters and members once the parent chain is merged in. */
  effectiveParameters?: UdtParameter[] | null;
  effectiveMembers?: UdtMember[] | null;
}

export interface UdtInstance {
  id: string;
  typeId: string;
  tag: { id: string; path: string; name: string };
  type?: UdtType;
  memberTags?: Tag[];
  /** Tags added to this instance, which its type has no member for. The instance owns them: they move, copy and go with it. */
  extraTags?: Tag[];
  /** The instance's parameter values: JSON text in some responses, an object in others. Read it through parseInstanceParams. */
  parameters?: string | Record<string, string>;
  /**
   * One of the gateway's own folders (a client, a connection or a module under [system]), read as an instance of its built-in
   * type. It has no rows and no parameters, it comes and goes with what it stands for, and nothing can edit, move, sync or
   * delete it. Its id is the folder's tag id (`virtual:<path>`).
   */
  builtIn?: boolean;
}

export interface UserPrefs {
  mode: "light" | "dark" | "system";
  /** The surface theme used in light mode, by id. The dashboard knows the ids; an unknown one is the Scadex theme. */
  lightTheme: string;
  /** The surface theme used in dark mode, by id. */
  darkTheme: string;
  /** A named accent ("default" is Scadex's own), or a colour the person picked as "#rrggbb". */
  accent: string;
  /** How much room sits between things: padding, gaps and the height of controls. */
  density: "compact" | "snug" | "normal" | "relaxed" | "comfortable";
  radius?: "none" | "sm" | "default" | "lg" | "xl";
  cornerShape?: "squircle" | "round";
  /** The text typeface, by id: "system" is Scadex's Inter, "native" the computer's own, "mono" the code font. The dashboard knows the ids; an unknown one is the default. */
  font?: string;
  /** The typeface of titles, by id; "auto" follows the text (Manrope with Scadex's Inter). */
  fontTitle?: string;
  /** The typeface of code, by id. */
  fontCode?: string;
  /** How big the whole interface is. */
  size?: "small" | "default" | "large" | "larger" | "largest";
  /** How big the letters of text are, apart from the rest of the interface. */
  textSize?: "small" | "default" | "large" | "larger" | "largest";
  /** How big titles are. */
  titleSize?: "small" | "default" | "large" | "larger" | "largest";
  /** How big code is. */
  codeSize?: "small" | "default" | "large" | "larger" | "largest";
  /** Whether tiles and the page sheet lift with a shadow. */
  elevation?: "flat" | "soft";
  /** The strength of hairlines between rows, panes and cards. */
  borders?: "subtle" | "default" | "strong";
  /** The navigation rail's colour: the theme's own, the accent, or a neutral. */
  rail?: "theme" | "accent" | "neutral";
  motion?: "full" | "reduced" | "none";
  sidebarSide?: "left" | "right";
  sidebarVariantOpen?: "sidebar" | "floating" | "inset";
  sidebarVariantCollapsed?: "sidebar" | "floating" | "inset";
  sidebarCollapsible?: "offcanvas" | "icon" | "none";
  /** The tags this person watches on Home, by path, in their order (up to 24). */
  watchlist?: string[];
}

/** The id of a role. An entry is for the roles it lists; the starter roles' ids are `viewer`, `operator`, `engineer` and `admin`. */
export type StartScreenRole = string;

/** A named entry point into the shared views. Many entries may point at the same view. */
export interface StartScreen {
  id: string;
  name: string;
  viewId: string;
  /** Null when the view has since been deleted. */
  viewName: string | null;
  viewType?: ViewType | null;
  missing: boolean;
  /** A code view nobody has published: operators see this entry once it is. */
  unpublished?: boolean;
  /** A label for grouping in the switcher. Empty means no group. */
  folder: string;
  /** Roles that see the entry. Empty means every role. */
  roles: StartScreenRole[];
  isDefault: boolean;
  order: number;
}

export interface StartScreenInput {
  name?: string;
  viewId?: string;
  folder?: string;
  roles?: StartScreenRole[];
  isDefault?: boolean;
}

export interface StartScreenList {
  /** The entries this user may see. Engineers who ask for all of them get every entry. */
  entries: StartScreen[];
  /** The roles an entry can be limited to: told only to someone who may edit start screens. */
  availableRoles?: RoleRef[];
  /** The entry to open: the user's own pick, else the gateway default, else the first. */
  defaultId: string | null;
  /** The user's own pick, if it is still available to them. */
  myChoice: string | null;
  gatewayOpenOnLaunch: boolean;
  /** Null follows the gateway setting. */
  myOpenOnLaunch: boolean | null;
  openOnLaunch: boolean;
  canManage: boolean;
}

export interface AppSettings {
  /** @deprecated Start screens moved to `startScreens`. Always empty. */
  startScreenId?: string | null;
  openStartOnLaunch: boolean;
  /** Absolute path to the project directory on the gateway host. When set, screens are stored as JSON files. */
  projectDir?: string | null;
}

export interface AuthToken {
  accessToken: string;
  refreshToken?: string;
  expiresIn?: number;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

// ── Export / Import ───────────────────────────────────────────────────────────

export interface TagExportEntry {
  relativePath: string;
  kind: string;
  enabled: boolean;
  producerModuleId?: string;
  producerInstanceId?: string;
  binding?: Record<string, unknown>;
  nodeId?: string;
  dataType?: number;
  sourceTag?: string;
  property?: string;
  sourceBit?: number;
  expression?: string;
  memoryStartValue?: string;
  memoryValue?: string;
  scope?: string;
  tooltip?: string;
  documentation?: string;
  engUnit?: string;
  formatString?: string;
  history?: TagHistoryConfig | null;
}

export interface TagExportDto {
  version: 1;
  type: 'tag-export';
  exportedPath: string;
  tags: TagExportEntry[];
}

export interface UdtTypeExportEntry {
  relativePath: string;
  name: string;
  typeColor?: string;
  documentation?: string;
  rootMemberKey?: string;
  /** The type this one extends, by absolute path. */
  parentTypePath?: string | null;
  /** False for a type that is off; absent means on. */
  enabled?: boolean | null;
  parameters: UdtParameter[];
  members: UdtMember[];
}

export interface UdtTypeExportDto {
  version: 1;
  type: 'udt-type-export';
  exportedPath: string;
  types: UdtTypeExportEntry[];
}

export interface WebSocketMessage {
  type: string;
  path?: string;
  value?: unknown;
  [key: string]: unknown;
}

// ── Alarms ──────────────────────────────────────────────────────────────────

/** The two bit conditions read the setpoint as a bit number (0 is the lowest) of a whole-number value, such as a status word. */
export type AlarmCondition = "greater" | "less" | "equal" | "notEqual" | "bitSet" | "bitClear";

/**
 * normal: nothing outstanding. active: condition true, not acknowledged.
 * acknowledged: condition true, acknowledged. cleared: condition false, still
 * waiting for an acknowledgement.
 */
export type AlarmState = "normal" | "active" | "acknowledged" | "cleared";

export interface Alarm {
  id: string;
  tagId: string;
  tagPath: string;
  name: string;
  /** 1 (least) to 1000 (most). */
  severity: number;
  condition: AlarmCondition;
  setpoint: number;
  /** How far the value must move back before the alarm clears. */
  deadband: number;
  /** How long the condition must hold before the alarm goes active. */
  onDelayMs: number;
  enabled: boolean;
  state: AlarmState;
  /** Identifies one activation, so an acknowledgement can't land on a later one. */
  occurrenceId: string | null;
  /** Set while an on-delay is running. */
  pendingSince: number | null;
  activatedAt: number | null;
  acknowledgedAt: number | null;
  acknowledgedBy: string | null;
  acknowledgedByName: string | null;
  clearedAt: number | null;
  /** The last value that could be evaluated. */
  value: number | null;
  quality: string | null;
  valueTimestamp: number | null;
  /** The newest value couldn't be trusted to evaluate, so this state may be out of date. */
  stale: boolean;
  /** Inherited from a UDT type — edited on the type or the member's overrides, not through the alarms API. */
  inherited?: boolean;
  /** Shelved until this time (ms since epoch): silenced in presentation, still evaluated. */
  shelvedUntil?: number | null;
}

/** Shelved right now: listed under "shelved", not among what demands attention. */
export function isShelved(alarm: { shelvedUntil?: number | null }, now = Date.now()): boolean {
  return alarm.shelvedUntil != null && alarm.shelvedUntil > now;
}

export interface AlarmInput {
  name: string;
  severity?: number;
  condition: AlarmCondition;
  setpoint: number;
  deadband?: number;
  onDelayMs?: number;
  enabled?: boolean;
}

export interface AlarmEvent {
  id: number;
  alarmId: string;
  tagId: string;
  tagPath: string;
  alarmName: string;
  severity: number;
  condition: AlarmCondition;
  setpoint: number;
  occurrenceId: string | null;
  kind: "active" | "acknowledged" | "cleared" | "shelved" | "unshelved";
  value: number | null;
  quality: string | null;
  valueTimestamp: number | null;
  principalId: string | null;
  principalName: string | null;
  reason: string | null;
  timestamp: number;
}

export interface AlarmHistoryQuery {
  alarmId?: string;
  /** A tag id or path. */
  tagId?: string;
  from?: number;
  to?: number;
  /** Pass the previous page's nextBefore to read further back. */
  before?: number;
  limit?: number;
}

export interface AlarmHistoryPage {
  events: AlarmEvent[];
  nextBefore: number | null;
}

/** Live frames from /sync. A frame's alarm with state "normal" is no longer outstanding. */
export type AlarmFrame =
  | { event: "alarm.snapshot"; data: { alarms: Alarm[] } }
  | { event: "alarm.active" | "alarm.acknowledged" | "alarm.cleared" | "alarm.updated" | "alarm.removed"; data: Alarm };

// ── Tag history ─────────────────────────────────────────────────────────────

/** `gateway`: the gateway's own historian. Any other value is the id of a database connection that holds the history. */
export const HISTORY_TARGET_GATEWAY = "gateway";

/** `onChange` stores a value when it changes (subject to the deadband and the time limits); `periodic` stores the current value on a fixed interval. */
export type HistorySampleMode = "onChange" | "periodic";
/** `auto` treats numbers as analog and everything else as discrete. `discrete` stores any change; `analog` applies the deadband to numbers. */
export type HistoryDeadbandStyle = "auto" | "discrete" | "analog";
/** `percent` is a percentage of the tag's engineering range (Scaling: low and high limits). */
export type HistoryDeadbandMode = "off" | "absolute" | "percent";

/** Which of a tag's values are stored as history, and where. Times are in milliseconds; 0 means "no limit". */
export interface TagHistoryConfig {
  enabled: boolean;
  target: string;
  sampleMode: HistorySampleMode;
  /** Periodic only: store the current value this often (100 ms to 7 days). */
  intervalMs: number;
  /** On change only: a change closer than this to the last stored sample is held, and the latest is stored when the time is up. */
  minTimeMs: number;
  /** On change only: store the current value again after this long without a sample, even if it didn't change. */
  maxTimeMs: number;
  deadbandStyle: HistoryDeadbandStyle;
  deadbandMode: HistoryDeadbandMode;
  /** Absolute: in the tag's units. Percent: of the engineering range. Ignored while the mode is `off`. */
  deadband: number;
}

/** The settings of a tag that has none of its own, applied the same way everywhere. */
export const DEFAULT_TAG_HISTORY: TagHistoryConfig = {
  enabled: true,
  target: HISTORY_TARGET_GATEWAY,
  sampleMode: "onChange",
  intervalMs: 1000,
  minTimeMs: 0,
  maxTimeMs: 0,
  deadbandStyle: "auto",
  deadbandMode: "off",
  deadband: 0,
};

/** Gateway-wide history behaviour. */
export interface HistorySettings {
  /** What a tag with no history settings of its own does: true records every change, false records nothing. The gateway's own tags are always recorded. */
  recordUnconfigured: boolean;
  /** How many tags have settings of their own. */
  configuredTags: number;
}

/** A place history can be stored: the gateway's historian, or a database connection. */
export interface HistoryTarget {
  /** `gateway`, or a database connection's id. */
  id: string;
  name: string;
  kind: "gateway" | "database";
  /** The database engine, for a database. */
  engine?: string;
  /** False when it can't take history right now (the connection is off, or isn't a SQL database), with `detail` saying why. */
  available: boolean;
  detail?: string | null;
  /** How many tags store their history here. */
  tags: number;
  /** A database's retention, cleanup and writer. Null for a connection that isn't a SQL database; absent for the gateway historian (see `HistorianStatus`). */
  store?: HistoryStore | null;
}

/** What follows a database that holds history: how long it keeps it, when it clears out the rest, and how the writing to it is going. */
export interface HistoryStore {
  /** Samples older than this many days are removed; 0 keeps everything. */
  retentionDays: number;
  cleanup: HistorianCleanup;
  lastCleanupAt: number | null;
  /** How many samples the last cleanup removed. */
  lastCleanupRows: number | null;
  lastCleanupError: string | null;
  nextCleanupAt: number | null;
  /** Null while nothing is being written to it. */
  writer: HistoryStoreWriter | null;
}

/** How copying values into a database is going: where in the gateway's value stream it is, and how far behind. */
export interface HistoryStoreWriter {
  position: number;
  streamHead: number;
  /** How many values are waiting to be written. */
  lag: number;
  lastWrittenAt: number | null;
  error: string | null;
}

/** What may be changed of a database's retention and cleanup: a field left out keeps its value. */
export interface HistoryStoreSettings {
  retentionDays?: number;
  cleanup?: HistorianCleanup;
}

// ── Historian module ────────────────────────────────────────────────────────

export interface HistorianStatus {
  running: boolean;
  retentionDays: number;
  /** The stream position stored so far, and how far behind the stream that is. */
  position: number;
  streamHead: number;
  lag: number;
  lastBatchAt: number | null;
  approximateSamples: number;
  tags: number;
  oldest: number | null;
  newest: number | null;
  sizeBytes: number;
  /** Periods the historian never received, because retention outran it. */
  gaps: { from: number; to: number; missedMessages: number }[];
  lastPrunedAt: number | null;
  lastPruneError: string | null;
  /** How many samples the last cleanup removed. */
  lastPrunedRows: number | null;
  /** When the next scheduled cleanup runs; null while the module is still opening. */
  nextPruneAt: number | null;
  cleanup: HistorianCleanup;
}

/**
 * When the historian removes samples older than its retention. `every`: every `everyHours` hours. `daily`: once a day at `at`
 * ("HH:mm", the gateway's time zone).
 */
export interface HistorianCleanup {
  mode: "every" | "daily";
  everyHours: number;
  at: string;
}

export interface HistorianSettings {
  retentionDays: number;
  cleanup: HistorianCleanup;
}

export interface HistorianPointsPage {
  path: string;
  tagId: number;
  start: number;
  end: number;
  points: { timestamp: number; sequence: number; value: unknown; quality: string; qualityDetail: string | null }[];
  /** More samples exist in the range: pass nextCursor to continue. */
  truncated: boolean;
  nextCursor: string | null;
}

export interface HistorianBucket {
  startMs: number;
  endMs: number;
  count: number;
  badCount: number;
  min: number | null;
  max: number | null;
  avg: number | null;
  first: number | null;
  last: number | null;
}

/** Where a stream sends its batches: a webhook (JSON) or an InfluxDB database connection (line protocol). */
export type EventStreamDestination = "webhook" | "influxdb";

/** Tag changes collected and sent on in batches to a webhook or to InfluxDB. */
export interface EventStream {
  id: string;
  name: string;
  enabled: boolean;
  tagPaths: string[];
  bufferSeconds: number;
  maxBatch: number;
  /** Empty for a stream to InfluxDB. */
  webhookUrl: string;
  destination: EventStreamDestination;
  /** The InfluxDB connection a stream to InfluxDB writes to; null for a webhook, or while none is chosen. */
  connectionId: string | null;
  connectionName: string | null;
  /** The measurement a stream to InfluxDB writes its points to. */
  measurement: string;
  createdAt: string;
}
export type EventStreamInput = Pick<EventStream, "name" | "tagPaths"> &
  Partial<Pick<EventStream, "enabled" | "bufferSeconds" | "maxBatch" | "webhookUrl" | "destination" | "connectionId" | "measurement">>;
/** sent; resent after a failure; failed (kept and tried again); dropped (InfluxDB called the batch itself wrong, so it isn't sent again). */
export type EventStreamDeliveryStatus = "sent" | "resent" | "failed" | "dropped";
export interface EventStreamDelivery {
  at: string;
  streamId: string;
  streamName: string;
  events: number;
  status: EventStreamDeliveryStatus;
  detail: string | null;
  /** Where it went: "webhook: host:port" or "influxdb: connection/bucket". */
  destination: string;
}

// ── Script engine (module io.scadex.cron, shown as "Scripts") ───────────────────

/** What a job does when it is started: run a script in the gateway's sandbox, or write one value to a tag. */
export type CronAction =
  | { kind: "script"; script: string; path?: null; value?: null }
  | { kind: "write"; path: string; value: unknown; script?: null };

/** running while it goes; skipped when its time came while the last run was still going; missed when the gateway was down or fell behind. */
export type CronOutcome = "running" | "succeeded" | "failed" | "skipped" | "missed";

/** What starts a job: a clock time, an interval, a tag changing, an alarm moving, a message, or the engine starting or stopping. */
export type CronTriggerKind = "cron" | "interval" | "tag-change" | "alarm" | "message" | "startup" | "shutdown";
/** Why a run started: schedule (a cron time), timer (an interval), manual, catch-up, or the kind of event that set it off. */
export type CronRunTrigger = "schedule" | "timer" | "manual" | "catch-up" | "tag-change" | "alarm" | "message" | "startup" | "shutdown";
/** The old name of {@link CronRunTrigger}. */
export type CronTrigger = CronRunTrigger;
export type CronIntervalMode = "fixed-rate" | "fixed-delay";
export type CronTagChangeOn = "value" | "quality" | "timestamp";
export type CronAlarmEventKind = "active" | "acknowledged" | "cleared";
/** all: every run is kept with its log and writes. problems: failed runs, plus skipped and missed ones; the numbers count every run. */
export type CronRecordPolicy = "all" | "problems";
/** paused: switched off. invalid: its schedule can't be kept here. new: hasn't run yet. Otherwise how its last run ended. */
export type CronHealth = "healthy" | "failing" | "missed" | "paused" | "invalid" | "new";
/** listening: switched on and waiting for events (tag change, alarm, message, startup, shutdown). */
export type CronJobState = "scheduled" | "running" | "paused" | "invalid" | "idle" | "listening";

/**
 * What starts a job. Only the fields of its kind are filled in a job the gateway returns; the others are null.
 * In an input, leave out what doesn't belong to the kind.
 */
export interface CronJobTrigger {
  kind: CronTriggerKind;
  /** cron: five fields, minute, hour, day of the month, month, day of the week. */
  schedule?: string | null;
  /** cron: the IANA zone the schedule keeps, such as Europe/Brussels. */
  timeZone?: string | null;
  /** interval: milliseconds between runs, 250 to 86 400 000. */
  everyMs?: number | null;
  /** interval: fixed-rate keeps a grid of times; fixed-delay waits that long after each run ends. */
  mode?: CronIntervalMode | null;
  /** tag-change: the tags to watch. */
  paths?: string[] | null;
  /** tag-change: which changes count. */
  on?: CronTagChangeOn[] | null;
  /** tag-change: run once at start for each tag's current value. */
  initial?: boolean | null;
  /** alarm: which moves of an alarm count. */
  events?: CronAlarmEventKind[] | null;
  /** alarm: only alarms on these tags; none means any. */
  sources?: string[] | null;
  /** alarm: only alarms of at least this severity. */
  minSeverity?: number | null;
  /** message: the handler's name, as system.util.sendMessage names it. */
  name?: string | null;
  /** startup: how long after the engine starts. */
  delaySeconds?: number | null;
}

/** A run as lists show it. */
export interface CronRunSummary {
  id: number;
  jobId: string;
  jobName: string;
  trigger: CronRunTrigger;
  /** One line on what set it off, such as "[default]Plant.Tank1.Level changed". Null for the clock triggers. */
  cause?: string | null;
  outcome: CronOutcome;
  /** The time the schedule named. Null for a run asked for by hand or started by an event. */
  scheduledFor: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  error: string | null;
  /** Who asked for a run by hand. */
  requestedBy: string | null;
  /** For a missed record: how many times were missed, from missedFrom to scheduledFor. */
  missedCount: number | null;
  missedFrom: string | null;
  logCount: number;
  writeCount: number;
}

/** A run with what it logged, returned and wrote. */
export interface CronRun extends CronRunSummary {
  logs: { level: "log" | "info" | "warn" | "error" | "debug"; message: string }[];
  value: unknown;
  writes: { path: string; value: unknown; applied: boolean; error: string | null }[];
  notes: string[];
}

export interface CronJob {
  id: string;
  name: string;
  description: string | null;
  trigger: CronJobTrigger;
  /** The trigger's schedule when it is a cron one, otherwise null. */
  schedule: string | null;
  /** The trigger's zone when it is a cron one, otherwise null. */
  timeZone: string | null;
  enabled: boolean;
  /** Cron only: after the gateway was down past a time, run once when it's back. */
  catchUp: boolean;
  /** The runs kept as rows: the job's own choice, or the default for its trigger. */
  record: CronRecordPolicy;
  /** True when record is the default for the trigger rather than the job's own choice. */
  recordDefault: boolean;
  /** A tag set true while the last run failed and false once one succeeds. */
  failureTag: string | null;
  action: CronAction;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  scheduleError: string | null;
  /** For cron and interval jobs. Null for jobs that wait for events. */
  nextRunAt: string | null;
  running: { runId: number; trigger: CronRunTrigger; startedAt: string; scheduledFor: string | null } | null;
  health: CronHealth;
  state: CronJobState;
  /** What the job has been told since the module started. Zeros for the clock triggers. */
  activity?: { events: number; dropped: number; lastEventAt: string | null };
  lastRun: CronRunSummary | null;
  lastSuccessAt: string | null;
  /** The latest runs kept as rows, oldest first. */
  recent: CronRunSummary[];
  last24h: { runs: number; succeeded: number; failed: number; skipped: number; missed: number; averageMs: number | null };
}

export interface CronJobInput {
  name: string;
  description?: string | null;
  /** What starts the job. Without it, schedule and timeZone make a cron trigger. */
  trigger?: CronJobTrigger;
  schedule?: string;
  timeZone?: string;
  enabled: boolean;
  catchUp?: boolean;
  /** Null (or left out) for the default of the trigger. */
  record?: CronRecordPolicy | null;
  failureTag?: string | null;
  action: CronAction;
}

export interface CronStatus {
  running: boolean;
  startedAt: string;
  jobs: number;
  enabled: number;
  paused: number;
  failing: number;
  runningNow: number;
  /** How many switched-on jobs are waiting for events. */
  listening?: number;
  /** Jobs per trigger kind. */
  byTrigger?: Partial<Record<CronTriggerKind, number>>;
  /** Tags the engine watches for tag-change jobs. */
  watchedTags?: number;
  eventsReceived?: number;
  eventsDropped?: number;
  /** How many scripts the engine runs at once. */
  concurrency?: number;
  limits?: { minIntervalMs: number; maxIntervalMs: number };
  /** False when the gateway offers modules no event feed, so event triggers can't start jobs. */
  events?: boolean;
  nextRun: { jobId: string; name: string; at: string } | null;
  last24h: { runs: number; succeeded: number; failed: number; skipped: number; missed: number };
  /** False when the gateway only knows UTC. */
  timeZoneData: boolean;
  /** False on a gateway too old to run scripts for modules. */
  scripts: boolean;
  scriptTimeLimitMs: number | null;
  keepRunsDays: number;
  keepRunsPerJob: number;
  lastError: string | null;
}

export interface CronRunsPage {
  runs: CronRunSummary[];
  /** Pass as before for the next page; null at the end. */
  nextBefore: number | null;
}

export interface CronPreview {
  valid: boolean;
  error: string | null;
  schedule: string;
  timeZone: string | null;
  next: string[];
}

/** How many message jobs took a message. */
export interface CronMessageResult {
  delivered: number;
}


// ── Tag providers ─────────────────────────────────────────────────────────────

/** What a role may do in one provider. */
/**
 * A named set of tags (Ignition's "tag provider"). Its tags' paths carry its name (`[Name]A.B`), every provider's alike. The list
 * starts with System (`system`: the gateway's own tags and the built-in types, read-only), then default, then the ones made here.
 */
export interface TagProvider {
  id: string;
  name: string;
  description: string;
  type: "Standard" | "System";
  status: "Active" | "Disabled" | "Error";
  statusDetail: string | null;
  enabled: boolean;
  readOnly: boolean;
  /** System only: always there, never renamed or deleted. */
  builtIn: boolean;
  tagCount: number | null;
  typeCount: number | null;
  previousName: string | null;
  /** The key its top-level tags name as their parent: "[Name]" ("[system]" for System). */
  root: string;
  /** The top of its types tree, "[Name]" like `root` (the types are a tree of their own, see `Tag.tree`). */
  typesRoot: string;
  /** Whether the person asking may change, switch and delete it. */
  canManage: boolean;
  /** The gateway's default provider: where a tag path written without a provider is read. Exactly one is; never System. */
  isGatewayDefault?: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface TagProviderInput {
  name?: string;
  description?: string;
  enabled?: boolean;
  readOnly?: boolean;
}

/** What a rename, or a move into default, rewrote. */
export interface ProviderRewriteSummary {
  tags: number;
  total: number;
  references: Record<string, number>;
}

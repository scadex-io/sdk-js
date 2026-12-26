/**
 * REST API client for SCADEX Gateway
 * Auto-attaches authentication tokens to requests
 */

import { getAccessToken } from "./auth.js";
import { STRUCTURE_BINDING, documentSource, nodeIdTemplate, parameterizedVariableMembers, structureMembers, structureParameters } from "./structure-members.js";
import type { MqttProtocolVersion, Tag, TagTree, TagIndexRow, OpcuaServer, OpcUaBrowseResult, OpcUaNodeValue, OpcUaTypeRef, OpcConvertToUdtDto, OpcConvertToUdtResult, MqttServer, MqttTopicEntry, User, Screen, ViewType, ViewRelease, ScreenComponentPayload, UdtType, UdtInstance, UdtParameter, UdtMember, UserPrefs, AppSettings, StartScreen, StartScreenInput, StartScreenList, TagExportDto, UdtTypeExportDto, GatewayStatus, GatewayLogEntry, GatewayDiagnostics, RuntimeHealth, ScriptConsoleResult, IdentityProvider, IdentityProviderInput, ScreenEditor, OpenView, Report, ReportInput, AlarmPipeline, AlarmPipelineInput, EventStream, EventStreamInput, EventStreamDelivery, EventStreamDeliveryStatus, AlarmPipelineDelivery, ApiKey, CreatedApiKey, ConnectionTagEntry, GatewayModule, ModuleLogLevel, ModuleLogEntry, ModuleLogPage, ModuleLogQuery, ModuleInstallResult, ModuleRemoveResult, DriverConnection, DriverConnectionInput, DriverConnectionUpdate, DriverConnectionTestResult, DriverBrowseResult, DriverTagProposal, DriverTagCreated, DriverLinkedTag, DriverConnectionStatus, TagWriteAuditEntry, GatewayClient, GatewayClientSubscription, DatabaseConnection, DatabaseConnectionInput, DatabaseEngineInfo, DatabaseStatus, StorageRoute, Alarm, AlarmInput, AlarmHistoryPage, AlarmHistoryQuery, HistorianStatus, HistorianPointsPage, HistorianBucket, HistorianSettings, TagHistoryConfig, HistorySettings, HistoryStore, HistoryStoreSettings, HistoryTarget, CronJob, CronJobInput, CronRun, CronRunsPage, CronStatus, CronPreview, CronOutcome, CronMessageResult, TagProvider, TagProviderInput, ProviderRewriteSummary } from "../types/index.js";
import type { DashboardConnection, DashboardInput, DashboardRecord, DashboardSummary, DashboardUpdate, DatabaseSchema, SqlPreviewRequest, SqlQueryResult, StoredQueryRequest } from "../types/dashboards.js";
import type { CallHomeStatus, NamedQuery, NamedQueryInput, NamedQueryResult, NamedQueryTestRequest } from "../types/queries.js";
import type { ActivationRequest, LicenseFetchResult, LicenseImportResult, LicenseRedeemResult, LicensingStatus } from "../types/licensing.js";
import type {
  ServiceActivationCode, ServiceEdited, ServiceHealth, ServiceIssued, ServiceKeyInput, ServiceLedgerRow, ServiceLicenceEdit, ServiceLicenceInput, ServiceLicenceQuery, ServiceLicenceRow, ServiceMintInput, ServiceUnclaimedInput, ServiceUnclaimedIssued, ServiceMinted, ServiceMintedKey,
  ServiceRevocationList, ServiceVendor, ServiceVendorCreated, ServiceVendorInput, ServiceVendorKey, ServiceVendorStatus, ServiceVoucherRow,
} from "../types/licensing-service.js";
import type { Role } from "../core/roles.js";
import type { AccessCheck, AccessCheckQuery, AccessEffective, Capability, GatewayRole, GatewayRoleInput, ImpersonationEntry, TagAccess, TagAccessRuleInput, WhoAmI } from "../types/permissions.js";
import type { BackupDestination, BackupDestinationInput, BackupFile, BackupScheduleInput, BackupScheduleState } from "../types/backup-schedule.js";
import type {
  ModuleApi, ModuleAsset, ModuleAssetList, ModuleAssetsClient, ModuleCollections, ModuleDocument, ModuleDocumentPage, ModuleDocumentQuery, ModuleDocumentsClient, ModuleUiList,
} from "../types/module-ui.js";
import type { ModuleUsageSnapshot } from "../types/module-usage.js";
import type { DriverSetup } from "../types/index.js";
import type { ModbusServerClient, ModbusServerLayoutInput, ModbusServerRow, ModbusServerRowInput, ModbusServerSettings, ModbusServerSettingsInput, ModbusServerStatus } from "../types/modbus-server.js";
import type { BrokerClients, BrokerPublishing, BrokerPublishingInput, BrokerSettings, BrokerSettingsInput, BrokerStatus, BrokerTls, BrokerUser, BrokerUserInput, BrokerUserUpdate } from "../types/mqtt-broker.js";
import type { VcActionResult, VcBranch, VcChange, VcCommit, VcCommitDetail, VcConflictFile, VcFileDiff, VcMergeMode, VcRemote, VcRemoteInput, VcResolution, VcStatus } from "../types/version-control.js";

/** Ids of the first-party modules. All are optional on any given gateway. */
export const MODULE_IDS = {
  opcua: "io.scadex.driver.opcua",
  mqtt: "io.scadex.driver.mqtt",
  modbus: "io.scadex.driver.modbus",
  historian: "io.scadex.historian",
  cron: "io.scadex.cron",
  versioning: "io.scadex.versioning",
  mqttBroker: "io.scadex.broker.mqtt",
  modbusServer: "io.scadex.server.modbus",
  /** The licensing service, which runs on the company's collector gateway and issues licences. A customer's gateway has none. */
  licensing: "io.scadex.licensing",
} as const;

/** A broker connection as the dashboard shows it, from the driver's own record of it. */
function mqttServerOf(connection: DriverConnection): MqttServer {
  const configuration = connection.configuration;
  return {
    id: connection.id,
    name: connection.name,
    enabled: connection.enabled,
    url: String(configuration.url ?? ""),
    username: typeof configuration.username === "string" ? configuration.username : null,
    clientId: typeof configuration.clientId === "string" ? configuration.clientId : null,
    qos: Number(configuration.qos ?? 0),
    protocolVersion: configuration.protocolVersion === "3.1.1" ? "3.1.1" : "5.0",
    trustAnyCertificate: configuration.trustAnyCertificate === true,
    managedBy: typeof configuration.managedBy === "string" ? configuration.managedBy : null,
  };
}

/** A request the gateway answered with an error. The body is kept so a caller can read what the gateway said, such as a conflict. */
export class ScadexApiError extends Error {
  constructor(readonly status: number, message: string, readonly body: unknown) {
    super(message);
    this.name = "ScadexApiError";
  }
}

/** Version control actions switch branches and apply them to the live project, which takes minutes on a big one. */
const VC_LONG = 5 * 60_000;

export class Client {
  private static readonly opcModuleBase = `/api/v1/modules/${MODULE_IDS.opcua}`;
  private static readonly mqttModuleBase = `/api/v1/modules/${MODULE_IDS.mqtt}`;
  private static readonly versioningBase = `/api/v1/modules/${MODULE_IDS.versioning}`;
  private baseUrl: string;
  private debug: boolean;
  private apiKey: string | undefined;

  /**
   * @param opts.apiKey an API key (`scx_...`), sent as `Authorization: Bearer` on every request. A browser app signed in with the
   * dashboard's cookie needs none; a script, a service or an AI agent does, since it has no cookie.
   */
  constructor(baseUrl: string, opts: { debug?: boolean; apiKey?: string } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.debug = opts.debug ?? false;
    this.apiKey = opts.apiKey || undefined;
  }

  /** The `Authorization` header this client sends, if it has a key or a stored token. */
  private authorization(): string | undefined {
    const token = this.apiKey ?? getAccessToken();
    return token ? `Bearer ${token}` : undefined;
  }

  /** Opt-in request logging — silent unless the client was created with `{ debug: true }`. */
  private log(...args: unknown[]): void {
    if (this.debug) console.log(...args);
  }

  /**
   * Make an authenticated HTTP request
   */
  private async request<T>(
    path: string,
    { timeoutMs = 30000, ...options }: RequestInit & { timeoutMs?: number } = {}
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    const headers: Record<string, string> = {};

    // Only set Content-Type for requests with a body. A form sets its own, with the boundary.
    if (options.body && !(typeof FormData !== "undefined" && options.body instanceof FormData)) {
      headers["Content-Type"] = "application/json";
    }

    if (options.headers) {
      const optionsHeaders =
        options.headers instanceof Headers
          ? Object.fromEntries(options.headers.entries())
          : (options.headers as Record<string, string>);
      Object.assign(headers, optionsHeaders);
    }

    const authorization = this.authorization();
    if (authorization) headers.Authorization = authorization;

    this.log(`[SDK] Requesting ${options.method || 'GET'} ${url}`);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => {
      this.log(`[SDK] Request timeout after ${timeoutMs / 1000}s: ${url}`);
      controller.abort();
    }, timeoutMs);

    try {
      this.log(`[SDK] Sending fetch request...`);
      const response = await fetch(url, {
        ...options,
        headers,
        signal: controller.signal,
      });

      this.log(`[SDK] Got response: ${response.status}`);

      if (!response.ok) {
        // The gateway says why, for example that a user is the last admin. A module's routes may say it as {"error": {"message"}} (the licensing service does).
        const errorBody = await response.json().catch(() => null) as { message?: unknown; error?: { message?: unknown } | null } | null;
        const reason = errorBody?.message ?? (typeof errorBody?.error === "object" ? errorBody.error?.message : undefined);
        throw new ScadexApiError(response.status, `HTTP ${response.status}: ${typeof reason === "string" ? reason : response.statusText}`, errorBody);
      }

      if (response.status === 204 || response.headers.get("content-length") === "0") {
        return undefined as T;
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        return undefined as T;
      }
      const data = (await response.json()) as T;
      this.log(`[SDK] Parsed response`);
      return data;
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** A driver module that isn't installed has no connections, rather than an error. */
  private async emptyIfNotInstalled<T>(list: () => Promise<T[]>): Promise<T[]> {
    try {
      return await list();
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("HTTP 404:")) return [];
      throw error;
    }
  }

  private static moduleBase(moduleId: string): string {
    return `/api/v1/runtime/modules/${encodeURIComponent(moduleId)}`;
  }

  private static queryString(query: object): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== "") params.set(key, String(value));
    }
    return params.size > 0 ? `?${params}` : "";
  }

  /** Reads server-sent events and hands each `log` event's data on. Ends cleanly when the stream does or is aborted. */
  private static async readEventStream(body: ReadableStream<Uint8Array>, onEntry: (entry: ModuleLogEntry) => void): Promise<void> {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        let end: number;
        while ((end = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const data = block.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).trimStart()).join("\n");
          if (data && block.includes("event: log")) onEntry(JSON.parse(data) as ModuleLogEntry);
        }
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      throw error;
    } finally {
      reader.releaseLock();
    }
  }

  private driverBase(moduleId: string): string {
    return `/api/v1/modules/${encodeURIComponent(moduleId)}`;
  }

  private neutralTagPayload(data: Record<string, unknown>): Record<string, unknown> {
    const payload = { ...data };
    const overrides = data.overrides && typeof data.overrides === "object"
      ? {
        ...(data.overrides as Record<string, unknown>),
        ...this.neutralBindingFields(data.overrides as Record<string, unknown>),
      }
      : data.overrides;
    Object.assign(payload, this.neutralBindingFields(data));
    if (overrides !== undefined) payload.overrides = overrides;
    return payload;
  }

  private neutralBindingFields(data: Record<string, unknown>): Record<string, unknown> {
    // An entry that speaks only the gateway's names, as its exports do, is already what the gateway reads. With one of the SDK's
    // own names beside them (a member as it was read, then edited) the binding is restated from those.
    const ownNames = ["serverId", "serverRef", "nodeId", "mqttServerId", "mqttServerRef", "topic", "payloadFormat"].some(key => key in data);
    const gatewayNames = ["binding", "producerModuleId", "producerInstanceId", "producerInstanceRef"].some(key => data[key] != null);
    if (!ownNames && gatewayNames) return {};
    const kind = data.kind;
    if (kind === "opcua" || "serverId" in data || "nodeId" in data) {
      return {
        producerModuleId: MODULE_IDS.opcua,
        producerInstanceId: data.serverId ?? null,
        producerInstanceRef: data.serverRef ?? data.serverId ?? null,
        binding: { nodeId: data.nodeId ?? null },
      };
    }
    if (kind === "mqtt" || "mqttServerId" in data || "topic" in data || "payloadFormat" in data) {
      return {
        producerModuleId: MODULE_IDS.mqtt,
        producerInstanceId: data.mqttServerId ?? null,
        producerInstanceRef: data.mqttServerRef ?? data.mqttServerId ?? null,
        binding: { topic: data.topic ?? null, payloadFormat: data.payloadFormat ?? null },
      };
    }
    return {};
  }

  private normalizeTag(tag: Tag & { binding?: { moduleId: string; instanceId: string | null; configuration: Record<string, unknown> } | null }): Tag {
    if (!tag.binding) return tag;
    // Discovery creates tags with the neutral kind "external"; screens key off the technology.
    if (tag.binding.moduleId === MODULE_IDS.opcua) {
      return {
        ...tag,
        kind: tag.kind === "external" ? "opcua" : tag.kind,
        opcua: {
          serverId: tag.binding.instanceId,
          nodeId: typeof tag.binding.configuration.nodeId === "string" ? tag.binding.configuration.nodeId : null,
        },
      } as Tag;
    }
    if (tag.binding.moduleId === MODULE_IDS.mqtt) {
      return {
        ...tag,
        kind: tag.kind === "external" ? "mqtt" : tag.kind,
        mqtt: {
          mqttServerId: tag.binding.instanceId,
          topic: typeof tag.binding.configuration.topic === "string" ? tag.binding.configuration.topic : null,
          payloadFormat: typeof tag.binding.configuration.payloadFormat === "string" ? tag.binding.configuration.payloadFormat : null,
        },
      } as Tag;
    }
    return tag;
  }

  private neutralUdtPayload<T extends { members?: UdtMember[] }>(data: T): T {
    if (!data.members) return data;
    return {
      ...data,
      members: data.members.map(member => this.neutralUdtMember(member)),
    };
  }

  /** A member row as the gateway stores it. A patch row (`overrides`) holds only what it changes, so its own binding fields stay out of it. */
  private neutralUdtMember(member: UdtMember): UdtMember {
    if (member.overrides) return { ...member, overrides: this.neutralPatch(member.overrides as Record<string, unknown>) as UdtMember["overrides"] };
    return { ...member, ...this.neutralBindingFields(member as unknown as Record<string, unknown>) };
  }

  /**
   * An inherited member's overrides in the gateway's names. Unlike `neutralBindingFields`, which restates the whole binding,
   * this emits only the keys given: a patch that moves the node id must not also clear the parent's server.
   */
  private neutralPatch(patch: Record<string, unknown>): Record<string, unknown> {
    const { nodeId, serverRef, serverId, mqttServerRef, mqttServerId, topic, payloadFormat, kind, ...rest } = patch;
    const out: Record<string, unknown> = { ...rest };
    const binding: Record<string, unknown> = { ...((rest.binding as Record<string, unknown> | undefined) ?? {}) };
    if (nodeId !== undefined) binding.nodeId = nodeId;
    if (topic !== undefined) binding.topic = topic;
    if (payloadFormat !== undefined) binding.payloadFormat = payloadFormat;
    if (Object.keys(binding).length > 0) out.binding = binding;
    const opcuaRef = serverRef ?? serverId;
    if (opcuaRef !== undefined) out.producerInstanceRef = opcuaRef;
    const mqttRef = mqttServerRef ?? mqttServerId;
    if (mqttRef !== undefined) out.producerInstanceRef = mqttRef;
    if (kind !== undefined) {
      out.kind = kind;
      // "external" is a member of any driver: the patch names the driver itself, or leaves the parent's.
      if (kind !== "external") out.producerModuleId = kind === "opcua" ? MODULE_IDS.opcua : kind === "mqtt" ? MODULE_IDS.mqtt : null;
    }
    return out;
  }

  /** The reverse of `neutralPatch`: the gateway's override keys as the names a member uses. `moduleId` is the member's driver when the patch doesn't change it. */
  private normalizePatch(patch: Record<string, unknown>, moduleId: string | null | undefined): Record<string, unknown> {
    const module = (patch.producerModuleId as string | null | undefined) ?? moduleId;
    // Another driver's patch has no names of its own here: it reads as the gateway stores it.
    if (module && module !== MODULE_IDS.opcua && module !== MODULE_IDS.mqtt) return { ...patch };
    const { binding, producerModuleId: _, producerInstanceRef, ...rest } = patch;
    const out: Record<string, unknown> = { ...rest };
    const fields = binding && typeof binding === "object" ? (binding as Record<string, unknown>) : {};
    for (const key of ["nodeId", "topic", "payloadFormat"] as const) {
      if (typeof fields[key] === "string") out[key] = fields[key];
    }
    if (producerInstanceRef !== undefined) {
      out[module === MODULE_IDS.mqtt ? "mqttServerRef" : "serverRef"] = producerInstanceRef;
    }
    return out;
  }

  private normalizeUdtMember(member: UdtMember, effective?: UdtMember): UdtMember {
    if (member.overrides) {
      return { ...member, overrides: this.normalizePatch(member.overrides as Record<string, unknown>, effective?.producerModuleId) as UdtMember["overrides"] };
    }
    if (member.producerModuleId === MODULE_IDS.opcua) {
      return {
        ...member,
        serverRef: member.producerInstanceRef ?? undefined,
        nodeId: typeof member.binding?.nodeId === "string" ? member.binding.nodeId : undefined,
      };
    }
    if (member.producerModuleId === MODULE_IDS.mqtt) {
      return {
        ...member,
        mqttServerRef: member.producerInstanceRef ?? undefined,
        topic: typeof member.binding?.topic === "string" ? member.binding.topic : undefined,
        payloadFormat: typeof member.binding?.payloadFormat === "string" ? member.binding.payloadFormat : undefined,
      };
    }
    return member;
  }

  private normalizeUdtType(type: UdtType): UdtType {
    const effective = type.effectiveMembers ?? undefined;
    return {
      ...type,
      members: type.members.map(member => this.normalizeUdtMember(member, effective?.find(m => m.memberPath === member.memberPath))),
      ...(effective ? { effectiveMembers: effective.map(member => this.normalizeUdtMember(member)) } : {}),
    };
  }

  private normalizeUdtInstance(instance: UdtInstance): UdtInstance {
    return {
      ...instance,
      // The instance list carries only a summary of its type, with no members to normalize.
      type: instance.type?.members ? this.normalizeUdtType(instance.type) : instance.type,
      memberTags: instance.memberTags?.map(tag => this.normalizeTag(tag)),
    };
  }

  private neutralTagExport(data: TagExportDto): TagExportDto {
    return {
      ...data,
      tags: data.tags.map(tag => ({ ...tag, ...this.neutralBindingFields(tag as unknown as Record<string, unknown>) })),
    };
  }

  private neutralUdtExport(data: UdtTypeExportDto): UdtTypeExportDto {
    return {
      ...data,
      types: data.types.map(type => ({
        ...type,
        members: type.members.map(member => this.neutralUdtMember(member)),
      })),
    };
  }

  /**
   * Tag providers: named sets of tags whose paths carry the provider's name (`[Plant]Area.Tank`).
   */
  tagProviders = {
    list: () => this.request<TagProvider[]>("/api/v1/tag-providers"),
    get: (idOrName: string) => this.request<TagProvider>(`/api/v1/tag-providers/${encodeURIComponent(idOrName)}`),
    create: (input: TagProviderInput & { name: string }) =>
      this.request<TagProvider>("/api/v1/tag-providers", { method: "POST", body: JSON.stringify(input) }),
    /**
     * Makes a provider the gateway's default: where tag paths written without a provider are read from now on. Nothing stored is
     * rewritten (every stored path names its provider). Admin only; System can't be the default.
     */
    setGatewayDefault: (id: string) =>
      this.request<unknown>("/api/v1/tag-providers/gateway-default", { method: "PUT", body: JSON.stringify({ id }) }),
    /** A rename answers with what it rewrote as well. */
    update: async (idOrName: string, input: TagProviderInput): Promise<{ provider: TagProvider; renamed: ProviderRewriteSummary | null }> => {
      const result = await this.request<TagProvider | { provider: TagProvider; renamed: ProviderRewriteSummary }>(
        `/api/v1/tag-providers/${encodeURIComponent(idOrName)}`, { method: "PATCH", body: JSON.stringify(input) });
      return "provider" in result ? result : { provider: result, renamed: null };
    },
    /**
     * An empty provider just goes. One with tags needs `mode`: "move" (into default; refused, listing them, when paths are taken
     * there) or "delete" with the provider's name typed as `confirmName`.
     */
    delete: (idOrName: string, opts: { mode?: "move" | "delete"; confirmName?: string } = {}) => {
      const p = new URLSearchParams();
      if (opts.mode) p.set("mode", opts.mode);
      if (opts.confirmName) p.set("confirmName", opts.confirmName);
      const query = p.toString();
      return this.request<{ id: string; name: string; movedTags: number; deletedTags: number; renamed: ProviderRewriteSummary | null }>(
        `/api/v1/tag-providers/${encodeURIComponent(idOrName)}${query ? `?${query}` : ""}`, { method: "DELETE" });
    },
  };

  /**
   * Tags API
   */
  tags = {
    /** Every tag whose current value isn't of good quality, by path (the tag table's "Bad quality" filter). */
    notGood: () => this.request<{ path: string; quality: "uncertain" | "bad" }[]>("/api/v1/runtime/tags/not-good"),
    /** Which tags read which bit of which word, grouped by the word's path. */
    bitMaps: () => this.request<{ source: string; bits: { bit: number; path: string }[] }[]>("/api/v1/tags/bit-maps"),
    /**
     * How many tags a person made that the caller can see: the tags tree without the gateway's own ([system]), its folders and the
     * instances of types. For a figure that says "N tags", without downloading every row of `list`.
     */
    count: () => this.request<{ count: number }>("/api/v1/tags/count"),
    /**
     * Every row of both trees of every provider with only its path, kind, data type and tree: what it takes to complete, find
     * and check tag paths, in about a tenth of what {@link list} sends.
     */
    index: () => this.request<TagIndexRow[]>("/api/v1/tags/index"),
    /**
     * Every row of every provider: both trees, each row saying which (`tree`), unless `tree` asks for one. `serverId` lists
     * the tags bound to one connection.
     */
    list: (opts?: string | { serverId?: string; tree?: TagTree }) => {
      const { serverId, tree } = typeof opts === "string" ? { serverId: opts, tree: undefined } : opts ?? {};
      const p = new URLSearchParams();
      if (serverId) {
        p.set("serverId", serverId);
        p.set("producerInstanceId", serverId);
      }
      if (tree) p.set("tree", tree);
      const q = p.toString();
      return this.request<Tag[]>(q ? `/api/v1/tags?${q}` : "/api/v1/tags").then(tags => tags.map(tag => this.normalizeTag(tag)));
    },
    /**
     * What is directly in a folder (`[P]`: a provider's top; null: the gateway default's top), in the tags tree unless
     * `tree` is "types" (`listChildren("[P]", { tree: "types" })` is P's types top).
     */
    listChildren: (parentPath: string | null, opts?: string | { serverId?: string; tree?: TagTree }) => {
      const { serverId, tree } = typeof opts === "string" ? { serverId: opts, tree: undefined } : opts ?? {};
      const p = new URLSearchParams({ parentPath: parentPath ?? "null" });
      if (serverId) {
        p.set("serverId", serverId);
        p.set("producerInstanceId", serverId);
      }
      if (tree) p.set("tree", tree);
      return this.request<Tag[]>(`/api/v1/tags?${p}`).then(tags => tags.map(tag => this.normalizeTag(tag)));
    },
    get: (id: string) => this.request<Tag>(`/api/v1/tags/${id}`).then(tag => this.normalizeTag(tag)),
    create: (data: {
      path: string; name: string; kind: string;
      parentPath?: string; enabled?: boolean;
      producerModuleId?: string | null; producerInstanceId?: string | null;
      binding?: Record<string, unknown> | null;
      serverId?: string | null; nodeId?: string | null; dataType?: number;
      mqttServerId?: string | null; topic?: string | null; payloadFormat?: string | null;
      sourceTag?: string | null; property?: string | null; sourceBit?: number | null;
      expression?: string | null;
      memoryStartValue?: string | null;
      tooltip?: string; documentation?: string;
      engUnit?: string; formatString?: string;
      history?: TagHistoryConfig | null;
    }) =>
      this.request<Tag>("/api/v1/tags", {
        method: "POST",
        body: JSON.stringify(this.neutralTagPayload(data)),
      }).then(tag => this.normalizeTag(tag)),
    update: (id: string, data: {
      name?: string; kind?: string; parentPath?: string | null; enabled?: boolean;
      serverId?: string | null; nodeId?: string | null; dataType?: number | null;
      mqttServerId?: string | null; topic?: string | null; payloadFormat?: string | null;
      /** `sourceBit` of -1 stops following a bit and follows the whole value again. */
      sourceTag?: string | null; property?: string | null; sourceBit?: number | null;
      expression?: string | null;
      memoryStartValue?: string | null;
      memoryValue?: string | null;
      tooltip?: string; documentation?: string;
      engUnit?: string; formatString?: string;
      /** Null puts the tag back on the gateway's default; absent leaves it alone. */
      history?: TagHistoryConfig | null;
      overrides?: Record<string, unknown>;
    }) =>
      this.request<Tag>(`/api/v1/tags/${id}`, {
        method: "PATCH",
        body: JSON.stringify(this.neutralTagPayload(data)),
      }).then(tag => this.normalizeTag(tag)),
    resolve: (id: string) =>
      this.request<{ nodeId?: string | null; sourceTag: string | null; property: string | null; sourceBit?: number | null; producerModuleId?: string; binding?: Record<string, unknown> }>(`/api/v1/tags/${id}/resolve`)
        .then(result => ({
          ...result,
          nodeId: result.nodeId ?? (result.producerModuleId === MODULE_IDS.opcua && typeof result.binding?.nodeId === "string" ? result.binding.nodeId : null),
        })),
    /** Makes the tag's source send its current value again (everything under it for a folder, instance or type). */
    restart: (id: string) =>
      this.request<{ tags: number; driverTags: number; connections: number }>(`/api/v1/tags/${id}/restart`, { method: "POST" }),
    move: (id: string, newParentPath: string | null) =>
      this.request<Tag>(`/api/v1/tags/${id}/move`, { method: "POST", body: JSON.stringify({ newParentPath }) }),
    /** Deep copy of a tag, folder or UDT instance, keeping scaling, overrides, bindings and alarms. */
    copy: (id: string, opts: { newName: string; targetParentPath?: string | null }) =>
      this.request<Tag>(`/api/v1/tags/${id}/copy`, { method: "POST", body: JSON.stringify({ newName: opts.newName, targetParentPath: opts.targetParentPath ?? null }) })
        .then(tag => this.normalizeTag(tag)),
    delete: (id: string) =>
      this.request<void>(`/api/v1/tags/${id}`, { method: "DELETE" }),
    export: (path: string) =>
      this.request<TagExportDto>(`/api/v1/tags/export?path=${encodeURIComponent(path)}`),
    importTags: (targetPath: string, data: TagExportDto) =>
      this.request<void>("/api/v1/tags/import", { method: "POST", body: JSON.stringify({ targetPath, data: this.neutralTagExport(data) }) }),
  };

  /**
   * The module system: what is installed, and the controls to run it. Everyone signed in can list modules.
   * Start, stop, restart and the logs need an engineer. Install and remove need an administrator.
   */
  modules = {
    list: () => this.request<GatewayModule[]>("/api/v1/runtime/modules"),
    get: (moduleId: string) =>
      this.request<GatewayModule>(`${Client.moduleBase(moduleId)}`).catch(error => {
        if (error instanceof ScadexApiError && error.status === 404) return null;
        throw error;
      }),
    /** Starts a stopped or failed module, reading its folder afresh. It stays started across gateway restarts. */
    start: (moduleId: string) => this.request<GatewayModule>(`${Client.moduleBase(moduleId)}/start`, { method: "POST" }),
    /** Stops a module and keeps it stopped, across gateway restarts, until it is started again. */
    stop: (moduleId: string) => this.request<GatewayModule>(`${Client.moduleBase(moduleId)}/stop`, { method: "POST" }),
    /** Stops a module, loads its code afresh and starts it. */
    restart: (moduleId: string) => this.request<GatewayModule>(`${Client.moduleBase(moduleId)}/restart`, { method: "POST" }),
    /**
     * Installs a module from a zip of its folder. An installed id needs `replace` to be upgraded.
     * The module starts unless `start` is false.
     */
    install: (file: Blob, opts: { replace?: boolean; start?: boolean; fileName?: string } = {}) => {
      const form = new FormData();
      form.append("file", file, opts.fileName ?? (file instanceof File ? file.name : "module.zip"));
      const params = new URLSearchParams();
      if (opts.replace) params.set("replace", "true");
      if (opts.start === false) params.set("start", "false");
      const query = params.size > 0 ? `?${params}` : "";
      return this.request<ModuleInstallResult>(`/api/v1/runtime/modules${query}`, { method: "POST", body: form });
    },
    /**
     * Removes a module's package. Its tags, connections, settings and data are kept so it can be installed again,
     * unless `purgeData` is set, which deletes what the module itself stored. Tags are never deleted.
     */
    remove: (moduleId: string, opts: { purgeData?: boolean } = {}) =>
      this.request<ModuleRemoveResult>(`${Client.moduleBase(moduleId)}${opts.purgeData ? "?purgeData=true" : ""}`, { method: "DELETE" }),
    /** What a module's own log keeps. Takes effect at once and is remembered across restarts. */
    setLogLevel: (moduleId: string, level: ModuleLogLevel) =>
      this.request<GatewayModule>(`${Client.moduleBase(moduleId)}/log-level`, { method: "PUT", body: JSON.stringify({ level }) }),
    /** A module's log, newest first. Pass `nextBefore` from the reply as `before` for the next page. */
    logs: (moduleId: string, query: ModuleLogQuery = {}) =>
      this.request<ModuleLogPage>(`${Client.moduleBase(moduleId)}/logs${Client.queryString(query)}`),
    /** The address that downloads the kept log files as text. */
    logDownloadUrl: (moduleId: string) => `${this.baseUrl}${Client.moduleBase(moduleId)}/logs/download`,
    /**
     * Follows a module's log live: the backlog since `after`, then each line as it is written. Resolves when the
     * stream ends or `signal` aborts. The gateway pings every 15 seconds, so a silent stream is still alive.
     */
    followLogs: async (
      moduleId: string,
      opts: { level?: ModuleLogLevel; after?: number; signal?: AbortSignal },
      onEntry: (entry: ModuleLogEntry) => void,
    ): Promise<void> => {
      const headers: Record<string, string> = { Accept: "text/event-stream" };
      const authorization = this.authorization();
      if (authorization) headers.Authorization = authorization;
      const query = Client.queryString({ level: opts.level, after: opts.after });
      const response = await fetch(`${this.baseUrl}${Client.moduleBase(moduleId)}/logs/stream${query}`, { headers, signal: opts.signal });
      if (!response.ok || !response.body) {
        const body = await response.json().catch(() => null) as { message?: unknown } | null;
        throw new ScadexApiError(response.status, `HTTP ${response.status}: ${typeof body?.message === "string" ? body.message : response.statusText}`, body);
      }
      await Client.readEventStream(response.body, onEntry);
    },
  };

  /**
   * What running modules put in the dashboard: the navigation they declare (only the sections the signed-in role may see), and the address of the
   * script that draws their pages. Any signed-in person can read it.
   */
  moduleUi = {
    list: () => this.request<ModuleUiList>("/api/v1/runtime/ui"),
  };

  /**
   * What each module has cost the gateway since it started and in the last fifteen minutes (ten seconds a point), beside the gateway's own figures.
   * Counts are exact; CPU and allocated memory are attributed to the module (see {@link ModuleUsageSnapshot}). Any signed-in person can read it.
   */
  moduleUsage = () => this.request<ModuleUsageSnapshot>("/api/v1/runtime/modules/usage");

  /**
   * A module's own routes, `/api/v1/modules/{id}/...`, as the signed-in person: JSON in, JSON out. What a module's page uses to reach the module's
   * own code. A failed call throws a `ScadexApiError` that keeps the body the module sent.
   */
  moduleApi = (moduleId: string): ModuleApi => {
    const base = `/api/v1/modules/${encodeURIComponent(moduleId)}`;
    const route = (path: string) => `${base}${path.startsWith("/") ? path : `/${path}`}`;
    const send = <T>(method: string, path: string, body?: unknown) =>
      this.request<T>(route(path), { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return {
      get: <T = unknown>(path: string) => send<T>("GET", path),
      post: <T = unknown>(path: string, body?: unknown) => send<T>("POST", path, body ?? {}),
      put: <T = unknown>(path: string, body?: unknown) => send<T>("PUT", path, body ?? {}),
      patch: <T = unknown>(path: string, body?: unknown) => send<T>("PATCH", path, body ?? {}),
      delete: <T = unknown>(path: string) => send<T>("DELETE", path),
      url: (path: string) => `${this.baseUrl}${route(path)}`,
    };
  };

  /**
   * The documents the gateway keeps for a module (collections of JSON objects, private to it, in the gateway's database and its backups).
   * Who may read and who may write is what the module's `module.json` says under `access` (viewers read and engineers write by default).
   */
  moduleDocuments = (moduleId: string): ModuleDocumentsClient => {
    const base = `${Client.moduleBase(moduleId)}/data`;
    const item = (collection: string, id: string) => `${base}/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`;
    const match = (opts?: { ifVersion?: number }): Record<string, string> => (opts?.ifVersion === undefined ? {} : { "If-Match": String(opts.ifVersion) });
    return {
      collections: () => this.request<ModuleCollections>(base),
      query: <T = Record<string, unknown>>(collection: string, query: ModuleDocumentQuery = {}) =>
        this.request<ModuleDocumentPage<T>>(`${base}/${encodeURIComponent(collection)}/query`, { method: "POST", body: JSON.stringify(query) }),
      get: async <T = Record<string, unknown>>(collection: string, id: string) => {
        try {
          return await this.request<ModuleDocument<T>>(item(collection, id));
        } catch (error) {
          if (error instanceof ScadexApiError && error.status === 404) return null;
          throw error;
        }
      },
      create: <T = Record<string, unknown>>(collection: string, value: T) =>
        this.request<ModuleDocument<T>>(`${base}/${encodeURIComponent(collection)}`, { method: "POST", body: JSON.stringify(value) }),
      put: <T = Record<string, unknown>>(collection: string, id: string, value: T, opts?: { ifVersion?: number }) =>
        this.request<ModuleDocument<T>>(item(collection, id), { method: "PUT", body: JSON.stringify(value), headers: match(opts) }),
      patch: <T = Record<string, unknown>>(collection: string, id: string, patch: object, opts?: { ifVersion?: number }) =>
        this.request<ModuleDocument<T>>(item(collection, id), { method: "PATCH", body: JSON.stringify(patch), headers: match(opts) }),
      delete: (collection: string, id: string, opts?: { ifVersion?: number }) =>
        this.request<void>(item(collection, id), { method: "DELETE", headers: match(opts) }),
      drop: async (collection: string) =>
        (await this.request<{ removed: number }>(`${base}/${encodeURIComponent(collection)}`, { method: "DELETE" })).removed,
    };
  };

  /**
   * The files the gateway keeps for a module (pictures, documents a module generates, what a person uploads in its pages), private to it. Served
   * with the type they were stored with: a picture or plain text shows in a page, anything else is a download.
   */
  moduleAssets = (moduleId: string): ModuleAssetsClient => {
    const base = `${Client.moduleBase(moduleId)}/assets`;
    const file = (path: string) => `${base}/${path.split("/").map(encodeURIComponent).join("/")}`;
    const notes = (metadata?: Record<string, string>) => (metadata && Object.keys(metadata).length > 0 ? JSON.stringify(metadata) : undefined);
    return {
      list: (prefix?: string) => this.request<ModuleAssetList>(`${base}${Client.queryString({ prefix })}`),
      put: (path: string, content: Blob | ArrayBuffer | Uint8Array | string, opts: { contentType?: string; metadata?: Record<string, string> } = {}) => {
        const type = opts.contentType ?? (content instanceof Blob && content.type ? content.type : typeof content === "string" ? "text/plain; charset=utf-8" : "application/octet-stream");
        const headers: Record<string, string> = { "Content-Type": type };
        const extra = notes(opts.metadata);
        if (extra) headers["X-Asset-Metadata"] = extra;
        return this.request<ModuleAsset>(file(path), { method: "PUT", body: content as BodyInit, headers, timeoutMs: 120_000 });
      },
      upload: (upload: File, opts: { path?: string; metadata?: Record<string, string> } = {}) => {
        const form = new FormData();
        form.append("file", upload, upload.name);
        if (opts.path) form.append("path", opts.path);
        const extra = notes(opts.metadata);
        if (extra) form.append("metadata", extra);
        return this.request<ModuleAsset>(base, { method: "POST", body: form, timeoutMs: 120_000 });
      },
      delete: (path: string) => this.request<void>(file(path), { method: "DELETE" }),
      url: (path: string, opts: { download?: boolean } = {}) => `${this.baseUrl}${file(path)}${opts.download ? "?download=true" : ""}`,
      read: async (path: string) => {
        const headers: Record<string, string> = {};
        const authorization = this.authorization();
        if (authorization) headers.Authorization = authorization;
        const response = await fetch(`${this.baseUrl}${file(path)}`, { headers });
        if (response.status === 404) return null;
        if (!response.ok) {
          const body = await response.json().catch(() => null) as { message?: unknown } | null;
          throw new ScadexApiError(response.status, `HTTP ${response.status}: ${typeof body?.message === "string" ? body.message : response.statusText}`, body);
        }
        return await response.blob();
      },
    };
  };

  /** Alarm definitions, what is outstanding now, and what happened over time. */
  alarms = {
    /** Every definition the engine evaluates, inherited UDT alarms included. */
    list: () => this.request<Alarm[]>("/api/v1/alarms"),
    listForTag: (tagId: string) =>
      this.request<Alarm[]>(`/api/v1/tags/${encodeURIComponent(tagId)}/alarms`),
    create: (tagId: string, input: AlarmInput) =>
      this.request<Alarm>(`/api/v1/tags/${encodeURIComponent(tagId)}/alarms`, { method: "POST", body: JSON.stringify(input) }),
    get: (id: string) => this.request<Alarm>(`/api/v1/alarms/${encodeURIComponent(id)}`),
    update: (id: string, input: AlarmInput) =>
      this.request<Alarm>(`/api/v1/alarms/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(input) }),
    delete: (id: string) => this.request<void>(`/api/v1/alarms/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Everything outstanding: active, acknowledged, and cleared but not yet acknowledged. */
    active: () => this.request<Alarm[]>("/api/v1/alarms/active"),
    history: (query: AlarmHistoryQuery = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) params.set(key, String(value));
      }
      return this.request<AlarmHistoryPage>(`/api/v1/alarms/history?${params}`);
    },
    /** Silence one alarm's presentation for a while; it keeps evaluating and reappears by itself. */
    shelve: (id: string, durationMs: number) =>
      this.request<Alarm>(`/api/v1/alarms/${encodeURIComponent(id)}/shelve`, { method: "POST", body: JSON.stringify({ durationMs }) }),
    unshelve: (id: string) =>
      this.request<Alarm>(`/api/v1/alarms/${encodeURIComponent(id)}/unshelve`, { method: "POST" }),
    /** Pass the occurrenceId you are looking at, so a newer firing is not acknowledged unseen. */
    acknowledge: (id: string, occurrenceId?: string | null) =>
      this.request<Alarm>(`/api/v1/alarms/${encodeURIComponent(id)}/acknowledge`, {
        method: "POST",
        body: JSON.stringify({ occurrenceId: occurrenceId ?? null }),
      }),
  };

  /** The optional historian module. These fail with HTTP 404 on a gateway without it, except status. */
  historian = {
    /** Null when the module isn't installed or running. */
    status: async () => {
      try {
        return await this.request<HistorianStatus>(`${this.driverBase(MODULE_IDS.historian)}/status`);
      } catch (error) {
        if (error instanceof Error && /^HTTP (404|503):/.test(error.message)) return null;
        throw error;
      }
    },
    points: (query: { path: string; start: number; end: number; limit?: number; cursor?: string }) => {
      const params = new URLSearchParams({ path: query.path, start: String(query.start), end: String(query.end) });
      if (query.limit !== undefined) params.set("limit", String(query.limit));
      if (query.cursor !== undefined) params.set("cursor", query.cursor);
      return this.request<HistorianPointsPage>(`${this.driverBase(MODULE_IDS.historian)}/points?${params}`);
    },
    buckets: (query: { path: string; start: number; end: number; buckets?: number }) => {
      const params = new URLSearchParams({ path: query.path, start: String(query.start), end: String(query.end) });
      if (query.buckets !== undefined) params.set("buckets", String(query.buckets));
      return this.request<{ path: string; tagId: number; start: number; end: number; buckets: HistorianBucket[] }>(
        `${this.driverBase(MODULE_IDS.historian)}/buckets?${params}`);
    },
    settings: () => this.request<HistorianSettings>(`${this.driverBase(MODULE_IDS.historian)}/settings`),
    updateSettings: (settings: HistorianSettings) =>
      this.request<HistorianSettings>(`${this.driverBase(MODULE_IDS.historian)}/settings`, {
        method: "PUT",
        body: JSON.stringify(settings),
      }),
    /** Removes what is past retention now, without waiting for the schedule. */
    cleanUp: () =>
      this.request<{ removed: number }>(`${this.driverBase(MODULE_IDS.historian)}/cleanup`, { method: "POST" }),
  };

  /** What the gateway stores of tag history, and where. The historian module's own retention is under `historian`. */
  history = {
    settings: () => this.request<HistorySettings>("/api/v1/history/settings"),
    updateSettings: (settings: { recordUnconfigured: boolean }) =>
      this.request<HistorySettings>("/api/v1/history/settings", { method: "PUT", body: JSON.stringify(settings) }),
    /** The places a tag's history can go. */
    targets: () => this.request<HistoryTarget[]>("/api/v1/history/targets"),
    /** A database's retention and cleanup (the gateway historian's are `historian.updateSettings`). A field left out keeps its value. */
    updateTargetSettings: (id: string, settings: HistoryStoreSettings) =>
      this.request<HistoryStore>(`/api/v1/history/targets/${encodeURIComponent(id)}/settings`, { method: "PUT", body: JSON.stringify(settings) }),
    /** Removes what is past a database's retention now, without waiting for its schedule. */
    cleanUpTarget: (id: string) =>
      this.request<{ removed: number }>(`/api/v1/history/targets/${encodeURIComponent(id)}/cleanup`, { method: "POST" }),
  };

  /** The optional cron jobs module. These fail with HTTP 404 on a gateway without it, except status. */
  cron = {
    /** Null when the module isn't installed or running. */
    status: async () => {
      try {
        return await this.request<CronStatus>(`${this.driverBase(MODULE_IDS.cron)}/status`);
      } catch (error) {
        if (error instanceof Error && /^HTTP (404|503):/.test(error.message)) return null;
        throw error;
      }
    },
    jobs: {
      list: () => this.request<CronJob[]>(`${this.driverBase(MODULE_IDS.cron)}/jobs`),
      get: (id: string) => this.request<CronJob>(`${this.driverBase(MODULE_IDS.cron)}/jobs/${encodeURIComponent(id)}`),
      create: (job: CronJobInput) =>
        this.request<CronJob>(`${this.driverBase(MODULE_IDS.cron)}/jobs`, { method: "POST", body: JSON.stringify(job) }),
      update: (id: string, job: CronJobInput) =>
        this.request<CronJob>(`${this.driverBase(MODULE_IDS.cron)}/jobs/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(job) }),
      delete: (id: string) =>
        this.request<void>(`${this.driverBase(MODULE_IDS.cron)}/jobs/${encodeURIComponent(id)}`, { method: "DELETE" }),
      /** Runs the job now, whatever its schedule, and answers when it has finished. */
      run: (id: string) =>
        this.request<CronRun>(`${this.driverBase(MODULE_IDS.cron)}/jobs/${encodeURIComponent(id)}/run`, { method: "POST" }),
    },
    /**
     * Tries a job's action without keeping a record: a script's writes are reported, not applied. For a job an event
     * starts, `sample` is what `event.value` is in the trial; without it the gateway makes one of the right shape.
     */
    test: (job: CronJobInput, sample?: unknown) =>
      this.request<CronRun>(`${this.driverBase(MODULE_IDS.cron)}/test`, {
        method: "POST",
        body: JSON.stringify(sample === undefined ? job : { ...job, sample }),
      }),
    /** What `system.util.sendMessage` does from outside a script: hands a message to the jobs that handle its name. */
    messages: {
      send: (name: string, payload: unknown = null) =>
        this.request<CronMessageResult>(`${this.driverBase(MODULE_IDS.cron)}/messages/${encodeURIComponent(name)}`, {
          method: "POST",
          body: JSON.stringify(payload),
        }),
    },
    runs: {
      list: (query: { job?: string; outcome?: CronOutcome; before?: number; limit?: number } = {}) => {
        const params = new URLSearchParams();
        if (query.job) params.set("job", query.job);
        if (query.outcome) params.set("outcome", query.outcome);
        if (query.before !== undefined) params.set("before", String(query.before));
        if (query.limit !== undefined) params.set("limit", String(query.limit));
        const suffix = params.size > 0 ? `?${params}` : "";
        return this.request<CronRunsPage>(`${this.driverBase(MODULE_IDS.cron)}/runs${suffix}`);
      },
      get: (id: number) => this.request<CronRun>(`${this.driverBase(MODULE_IDS.cron)}/runs/${id}`),
    },
    /** Checks a schedule and lists its next times. */
    preview: (schedule: string, timeZone: string, count = 5) => {
      const params = new URLSearchParams({ schedule, timeZone, count: String(count) });
      return this.request<CronPreview>(`${this.driverBase(MODULE_IDS.cron)}/preview?${params}`);
    },
  };

  /**
   * The optional MQTT Broker module. These fail with HTTP 404 or 503 on a gateway without it (or with it stopped), except status.
   * The logins, clients and settings are for engineers and administrators; changing them is for administrators.
   */
  mqttBroker = {
    /** Null when the module isn't installed or running. */
    status: async () => {
      try {
        return await this.request<BrokerStatus>(`${this.driverBase(MODULE_IDS.mqttBroker)}/status`);
      } catch (error) {
        if (error instanceof Error && /^HTTP (404|503):/.test(error.message)) return null;
        throw error;
      }
    },
    settings: {
      get: () => this.request<BrokerSettings>(`${this.driverBase(MODULE_IDS.mqttBroker)}/settings`),
      update: (settings: BrokerSettingsInput) =>
        this.request<BrokerSettings>(`${this.driverBase(MODULE_IDS.mqttBroker)}/settings`, { method: "PUT", body: JSON.stringify(settings) }),
    },
    publishing: {
      get: () => this.request<BrokerPublishing>(`${this.driverBase(MODULE_IDS.mqttBroker)}/publishing`),
      update: (publishing: BrokerPublishingInput) =>
        this.request<BrokerPublishing>(`${this.driverBase(MODULE_IDS.mqttBroker)}/publishing`, { method: "PUT", body: JSON.stringify(publishing) }),
    },
    users: {
      list: () => this.request<BrokerUser[]>(`${this.driverBase(MODULE_IDS.mqttBroker)}/users`),
      create: (user: BrokerUserInput) =>
        this.request<BrokerUser>(`${this.driverBase(MODULE_IDS.mqttBroker)}/users`, { method: "POST", body: JSON.stringify(user) }),
      update: (name: string, user: BrokerUserUpdate) =>
        this.request<BrokerUser>(`${this.driverBase(MODULE_IDS.mqttBroker)}/users/${encodeURIComponent(name)}`, { method: "PUT", body: JSON.stringify(user) }),
      delete: (name: string) =>
        this.request<void>(`${this.driverBase(MODULE_IDS.mqttBroker)}/users/${encodeURIComponent(name)}`, { method: "DELETE" }),
    },
    clients: () => this.request<BrokerClients>(`${this.driverBase(MODULE_IDS.mqttBroker)}/clients`),
    tls: {
      get: () => this.request<BrokerTls>(`${this.driverBase(MODULE_IDS.mqttBroker)}/tls`),
      set: (certificate: string, privateKey: string) =>
        this.request<BrokerTls>(`${this.driverBase(MODULE_IDS.mqttBroker)}/tls`, { method: "PUT", body: JSON.stringify({ certificate, privateKey }) }),
      remove: () => this.request<void>(`${this.driverBase(MODULE_IDS.mqttBroker)}/tls`, { method: "DELETE" }),
    },
  };

  /**
   * The Modbus Server module: the gateway as a Modbus TCP server. A register map says which tag is at which address.
   * The map and the clients are for engineers and administrators; changing anything is for administrators.
   */
  modbusServer = {
    /** Null when the module isn't installed or running. */
    status: async () => {
      try {
        return await this.request<ModbusServerStatus>(`${this.driverBase(MODULE_IDS.modbusServer)}/status`);
      } catch (error) {
        if (error instanceof Error && /^HTTP (404|503):/.test(error.message)) return null;
        throw error;
      }
    },
    settings: {
      get: () => this.request<ModbusServerSettings>(`${this.driverBase(MODULE_IDS.modbusServer)}/settings`),
      update: (settings: ModbusServerSettingsInput) =>
        this.request<ModbusServerSettings>(`${this.driverBase(MODULE_IDS.modbusServer)}/settings`, { method: "PUT", body: JSON.stringify(settings) }),
    },
    map: {
      list: () => this.request<ModbusServerRow[]>(`${this.driverBase(MODULE_IDS.modbusServer)}/map`),
      create: (row: ModbusServerRowInput) =>
        this.request<ModbusServerRow>(`${this.driverBase(MODULE_IDS.modbusServer)}/map`, { method: "POST", body: JSON.stringify(row) }),
      update: (id: string, row: ModbusServerRowInput) =>
        this.request<ModbusServerRow>(`${this.driverBase(MODULE_IDS.modbusServer)}/map/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(row) }),
      delete: (id: string) =>
        this.request<void>(`${this.driverBase(MODULE_IDS.modbusServer)}/map/${encodeURIComponent(id)}`, { method: "DELETE" }),
      layout: (layout: ModbusServerLayoutInput) =>
        this.request<ModbusServerRow[]>(`${this.driverBase(MODULE_IDS.modbusServer)}/map/layout`, { method: "POST", body: JSON.stringify(layout) }),
    },
    clients: () => this.request<ModbusServerClient[]>(`${this.driverBase(MODULE_IDS.modbusServer)}/clients`),
  };

  /**
   * Capability-driven driver API. Every IScadexDriverModule receives these
   * routes automatically, including third-party modules.
   */
  drivers = {
    list: async () => (await this.modules.list()).filter(module => module.kind === "driver" && module.driver && module.state === "running"),
    /** Each connection's live state, as the driver itself reports it. */
    status: (moduleId: string) =>
      this.request<{ connections: DriverConnectionStatus[] }>(`${this.driverBase(moduleId)}/status`),
    /** For a driver with the `setup-snippet` capability: the configuration for the agent that pushes to this connection. */
    setup: (moduleId: string, connectionId: string) =>
      this.request<DriverSetup>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}/setup`),
    connections: {
      list: (moduleId: string) =>
        this.request<DriverConnection[]>(`${this.driverBase(moduleId)}/connections`),
      get: (moduleId: string, connectionId: string) =>
        this.request<DriverConnection>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}`),
      create: (moduleId: string, input: DriverConnectionInput) =>
        this.request<DriverConnection>(`${this.driverBase(moduleId)}/connections`, {
          method: "POST",
          body: JSON.stringify(input),
        }),
      update: (moduleId: string, connectionId: string, input: DriverConnectionUpdate) =>
        this.request<DriverConnection>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}`, {
          method: "PUT",
          body: JSON.stringify(input),
        }),
      delete: (moduleId: string, connectionId: string) =>
        this.request<void>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}`, { method: "DELETE" }),
      test: (moduleId: string, connectionId: string) =>
        this.request<DriverConnectionTestResult>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}/test`, {
          method: "POST",
        }),
      tags: (moduleId: string, connectionId: string) =>
        this.request<DriverLinkedTag[]>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}/tags`),
    },
    browse: (moduleId: string, connectionId: string, parentId?: string | null, options?: Record<string, unknown>) =>
      this.request<DriverBrowseResult>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}/browse`, {
        method: "POST",
        body: JSON.stringify({ parentId: parentId ?? null, options: options ?? null }),
      }),
    discover: (moduleId: string, connectionId: string, sourceIds: string[], targetPath?: string, options?: Record<string, unknown>) =>
      this.request<DriverTagProposal[]>(`${this.driverBase(moduleId)}/connections/${encodeURIComponent(connectionId)}/discover`, {
        method: "POST",
        body: JSON.stringify({ sourceIds, targetPath: targetPath ?? null, options: options ?? null }),
      }),
    /** Makes a tag of each proposal. Rejects with the first failure, though the others may have been made: see createTagsSettled. */
    createTags: (moduleId: string, connectionId: string, proposals: DriverTagProposal[]) =>
      Promise.all(proposals.map(proposal => this.createProposedTag(moduleId, connectionId, proposal))),
    /**
     * Makes a tag of each proposal, all at once, and tells for each one whether it was made: the tag, or why not (the gateway's error).
     * Never rejects, so a caller can say which were made and offer the rest again.
     */
    createTagsSettled: async (moduleId: string, connectionId: string, proposals: DriverTagProposal[]): Promise<DriverTagCreated[]> => {
      const settled = await Promise.allSettled(proposals.map(proposal => this.createProposedTag(moduleId, connectionId, proposal)));
      return settled.map((result, index): DriverTagCreated => result.status === "fulfilled"
        ? { proposal: proposals[index]!, ok: true, tag: result.value }
        : { proposal: proposals[index]!, ok: false, error: result.reason });
    },
  };

  /** One proposed tag made as the driver proposed it, named after the last part of its path. */
  private createProposedTag(moduleId: string, connectionId: string, proposal: DriverTagProposal) {
    return this.tags.create({
      path: proposal.suggestedPath,
      name: proposal.suggestedPath.split(".").slice(-1)[0] ?? proposal.suggestedPath,
      kind: proposal.kind || "external",
      enabled: true,
      producerModuleId: moduleId,
      producerInstanceId: connectionId,
      binding: proposal.binding,
      dataType: proposal.dataType ?? undefined,
    });
  }

  /**
   * OPC Servers API
   */
  opc = {
    list: () => this.emptyIfNotInstalled(async (): Promise<OpcuaServer[]> => (await this.drivers.connections.list(MODULE_IDS.opcua)).map(connection => ({
      id: connection.id,
      name: connection.name,
      enabled: connection.enabled,
      url: typeof connection.configuration.url === "string" ? connection.configuration.url : "",
    }))),
    get: async (id: string): Promise<OpcuaServer> => {
      const connection = await this.drivers.connections.get(MODULE_IDS.opcua, id);
      return {
        id: connection.id,
        name: connection.name,
        enabled: connection.enabled,
        url: typeof connection.configuration.url === "string" ? connection.configuration.url : "",
      };
    },
    tags: async (id: string): Promise<ConnectionTagEntry[]> => (await this.drivers.connections.tags(MODULE_IDS.opcua, id)).map(tag => ({
      tagId: tag.tagId,
      tagPath: tag.path,
      tagName: tag.name,
      parentPath: tag.path.includes(".") ? tag.path.slice(0, tag.path.lastIndexOf(".")) : null,
      enabled: tag.enabled,
      nodeId: typeof tag.binding.nodeId === "string" ? tag.binding.nodeId : null,
      isUdtMember: false,
      udtInstancePath: null,
    })),
    browse: async (id: string, nodeId?: string): Promise<OpcUaBrowseResult> => {
      const result = await this.drivers.browse(MODULE_IDS.opcua, id, nodeId);
      return {
        statusCode: result.status === "ok" ? "Good" : (result.message ?? result.status),
        nodes: result.items.map(item => ({
          name: item.label,
          nodeId: item.id,
          nodeClass: Number(item.metadata?.nodeClass ?? (item.kind === "signal" ? 2 : 1)),
        })),
      };
    },
    readNode: (id: string, nodeId: string) =>
      this.request<OpcUaNodeValue>(`${Client.opcModuleBase}/servers/${id}/read?nodeId=${encodeURIComponent(nodeId)}`),
    getTypeRef: (id: string, nodeId: string) =>
      this.request<OpcUaTypeRef>(`${Client.opcModuleBase}/servers/${id}/typeref?nodeId=${encodeURIComponent(nodeId)}`),
    /** Creates a UDT type from the variables beneath a node, each bound to this server. */
    convertToUdt: async (id: string, dto: OpcConvertToUdtDto): Promise<OpcConvertToUdtResult> => {
      const name = dto.typePath.split(".").pop() ?? dto.typePath;
      // A structure node holds its whole value as one structure. When it does, one document member reads it and a derived
      // member per field follows it, which is one subscription instead of one per child variable.
      const node = await this.request<OpcUaNodeValue>(`${Client.opcModuleBase}/servers/${id}/read?nodeId=${encodeURIComponent(dto.nodeId)}`)
        .catch(() => null);
      const fields = node ? structureMembers(node.value) : null;
      let childrenError: string | null = null;
      const children = await this.request<{ variables: { relativePath: string; nodeId: string }[] }>(
        `${Client.opcModuleBase}/servers/${id}/structure?nodeId=${encodeURIComponent(dto.nodeId)}`)
        .then(result => result.variables)
        .catch((error: unknown) => { childrenError = error instanceof Error ? error.message : String(error); return [] as { relativePath: string; nodeId: string }[]; });
      // Node ids keep their path; only the scanned node's own name becomes {ID}.
      const binding = { nodeId: nodeIdTemplate(dto.nodeId), serverRef: STRUCTURE_BINDING.serverRef };

      if (children.length === 0) {
        if (!fields) throw new Error(childrenError
          ? `Couldn't read the variables beneath this node: ${childrenError}`
          : "This node has no variables to convert, and its value isn't a structure with fields.");
        const only = structureMembers(node?.value, binding)!;
        const type = await this.udt.types.create({
          path: dto.typePath, name, parameters: structureParameters(id), rootMemberKey: only.documentPath, members: only.members,
        });
        const skipped = childrenError ? [...only.skipped, `the node's own variables couldn't be read: ${childrenError}`] : only.skipped;
        return { typeId: type.id, typePath: type.path, fromStructure: true, skipped };
      }

      // Every variable beneath the node is in the type. Those the structure's value carries are read from the one
      // document; the rest keep their own node. Variables that hold others are folders.
      let documentName: string | undefined;
      const base = parameterizedVariableMembers(children, dto.nodeId);
      if (fields) {
        const taken = new Set(children.map(variable => variable.relativePath.split(".")[0]!.toLowerCase()));
        documentName = "doc";
        while (taken.has(documentName.toLowerCase())) documentName += "_";
      }
      const inValue = (path: string) => {
        let current: unknown = node?.value;
        for (const step of path.split(".")) {
          if (typeof current !== "object" || current === null || Array.isArray(current) || !(step in current)) return false;
          current = (current as Record<string, unknown>)[step];
        }
        return true;
      };
      const members = base.map(member => member.kind === "opcua" && documentName && inValue(member.memberPath)
        ? { memberPath: member.memberPath, kind: "derived" as const, sourceTag: documentSource(member.memberPath), property: "{TagPath}" }
        : member);
      if (documentName) members.unshift({ memberPath: documentName, kind: "opcua", nodeId: binding.nodeId, serverRef: binding.serverRef });
      const type = await this.udt.types.create({
        path: dto.typePath,
        name,
        parameters: structureParameters(id),
        ...(documentName ? { rootMemberKey: documentName } : {}),
        members,
      });
      return { typeId: type.id, typePath: type.path };
    },
    create: async (data: { name: string; url: string; enabled?: boolean }): Promise<OpcuaServer> => {
      const connection = await this.drivers.connections.create(MODULE_IDS.opcua, {
        name: data.name, enabled: data.enabled, configuration: { url: data.url },
      });
      return { id: connection.id, name: connection.name, enabled: connection.enabled, url: String(connection.configuration.url ?? "") };
    },
    update: async (id: string, data: { name?: string; url?: string; enabled?: boolean }) => {
      const connection = await this.drivers.connections.update(MODULE_IDS.opcua, id, {
        name: data.name, enabled: data.enabled, configuration: data.url === undefined ? undefined : { url: data.url },
      });
      return { id: connection.id, name: connection.name, enabled: connection.enabled, url: String(connection.configuration.url ?? "") };
    },
    delete: async (id: string) => this.drivers.connections.delete(MODULE_IDS.opcua, id),
  };

  /**
   * MQTT Brokers API
   */
  mqtt = {
    list: () => this.emptyIfNotInstalled(async (): Promise<MqttServer[]> => (await this.drivers.connections.list(MODULE_IDS.mqtt)).map(mqttServerOf)),
    get: async (id: string): Promise<MqttServer> => mqttServerOf(await this.drivers.connections.get(MODULE_IDS.mqtt, id)),
    tags: async (id: string): Promise<ConnectionTagEntry[]> => (await this.drivers.connections.tags(MODULE_IDS.mqtt, id)).map(tag => ({
      tagId: tag.tagId,
      tagPath: tag.path,
      tagName: tag.name,
      parentPath: tag.path.includes(".") ? tag.path.slice(0, tag.path.lastIndexOf(".")) : null,
      enabled: tag.enabled,
      topic: typeof tag.binding.topic === "string" ? tag.binding.topic : null,
      payloadFormat: typeof tag.binding.payloadFormat === "string" ? tag.binding.payloadFormat : null,
      isUdtMember: false,
      udtInstancePath: null,
    })),
    browseTopic: async (id: string) => (await this.drivers.browse(MODULE_IDS.mqtt, id)).items.map(item => ({
      topic: typeof item.binding.topic === "string" ? item.binding.topic : item.id,
      value: item.metadata?.value ?? "",
      retained: item.metadata?.retained === "true",
      source: (item.metadata?.source === "configured" || item.metadata?.source === "autoScan" ? item.metadata.source : "scan") as MqttTopicEntry["source"],
    })),
    setScanTopics: (id: string, topics: string[]) =>
      this.request<void>(`${Client.mqttModuleBase}/servers/${id}/browse`, { method: 'PUT', body: JSON.stringify({ topics }) }),
    create: async (data: {
      name: string; url: string;
      username?: string | null; password?: string | null;
      clientId?: string | null; qos?: number; enabled?: boolean;
      protocolVersion?: MqttProtocolVersion; trustAnyCertificate?: boolean;
    }): Promise<MqttServer> => mqttServerOf(await this.drivers.connections.create(MODULE_IDS.mqtt, {
      name: data.name,
      enabled: data.enabled,
      configuration: {
        url: data.url,
        username: data.username,
        password: data.password,
        clientId: data.clientId,
        qos: data.qos ?? 0,
        ...(data.protocolVersion === undefined ? {} : { protocolVersion: data.protocolVersion }),
        ...(data.trustAnyCertificate === undefined ? {} : { trustAnyCertificate: data.trustAnyCertificate }),
      },
    })),
    update: async (id: string, data: {
      name?: string; url?: string;
      username?: string | null; password?: string | null;
      clientId?: string | null; qos?: number; enabled?: boolean;
      protocolVersion?: MqttProtocolVersion; trustAnyCertificate?: boolean;
    }): Promise<MqttServer> => {
      const configuration = {
        ...(data.url === undefined ? {} : { url: data.url }),
        ...(data.username === undefined ? {} : { username: data.username }),
        ...(data.password === undefined ? {} : { password: data.password }),
        ...(data.clientId === undefined ? {} : { clientId: data.clientId }),
        ...(data.qos === undefined ? {} : { qos: data.qos }),
        ...(data.protocolVersion === undefined ? {} : { protocolVersion: data.protocolVersion }),
        ...(data.trustAnyCertificate === undefined ? {} : { trustAnyCertificate: data.trustAnyCertificate }),
      };
      return mqttServerOf(await this.drivers.connections.update(MODULE_IDS.mqtt, id, {
        name: data.name,
        enabled: data.enabled,
        configuration: Object.keys(configuration).length === 0 ? undefined : configuration,
      }));
    },
    delete: async (id: string) => this.drivers.connections.delete(MODULE_IDS.mqtt, id),
  };

  /**
   * Gateway status / diagnostics API
   */
  status = {
    get: async (): Promise<GatewayStatus> => {
      const [opc, mqtt, opcLive, mqttLive] = await Promise.all([
        this.opc.list(),
        this.mqtt.list(),
        this.moduleConnectionStatus(MODULE_IDS.opcua),
        this.moduleConnectionStatus(MODULE_IDS.mqtt),
      ]);
      return {
        opc: opc.map(server => {
          const live = opcLive.get(server.id);
          return { ...server, connected: live?.connected ?? false, tagCount: live?.tagCount ?? 0 };
        }),
        mqtt: mqtt.map(server => {
          const live = mqttLive.get(server.id);
          return { ...server, connected: live?.connected ?? false, topicCount: live?.topicCount ?? 0, tagCount: live?.tagCount ?? 0 };
        }),
      };
    },
  };

  private async moduleConnectionStatus(moduleId: string): Promise<Map<string, DriverConnectionStatus>> {
    const status = await this.emptyIfNotInstalled(async () =>
      (await this.request<{ connections: DriverConnectionStatus[] }>(`${this.driverBase(moduleId)}/status`)).connections);
    return new Map(status.map(connection => [connection.id, connection]));
  }

  /**
   * Users API (via admin endpoint)
   */
  users = {
    list: () => this.request<User[]>("/api/v1/admin/users"),
    /**
     * `roles` are role ids (`role`, a starter role's name, is the old way of naming one); with neither, a new person gets `viewer` if
     * that role exists. `setupToken` is for the first account on an empty gateway, when `admin.checkSetup()` says it is required.
     */
    create: (data: { email: string; name: string; password: string; roles?: string[]; role?: Role }, options: { setupToken?: string } = {}) =>
      this.request<User>("/api/v1/admin/users", {
        method: "POST",
        body: JSON.stringify(data),
        headers: options.setupToken ? { "X-Setup-Token": options.setupToken } : undefined,
      }),
    /** Makes the starter role of that name the person's only role. Prefer `setRoles`. */
    setRole: (id: string, role: Role) =>
      this.request<User>(`/api/v1/admin/users/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      }),
    /** Replaces the roles a person holds (role ids). Refused when it would leave nobody able to manage users and roles. */
    setRoles: (id: string, roles: string[]) =>
      this.request<User>(`/api/v1/admin/users/${encodeURIComponent(id)}/roles`, {
        method: "PUT",
        body: JSON.stringify({ roles }),
      }),
    delete: (id: string) =>
      this.request<void>(`/api/v1/admin/users/${id}`, { method: "DELETE" }),
    /**
     * Signs the caller in as another person (`user.impersonate`, a person's session only): the browser's cookie becomes theirs, for two
     * hours at most. Only people below the caller's highest role who hold nothing the caller doesn't. What decides who gets in does
     * nothing while impersonating. Stop with `impersonation.stop()`.
     */
    impersonate: (id: string) =>
      this.request<{ success: boolean; user: { id: string; name: string; email: string }; expiresAt: string }>(
        `/api/v1/admin/users/${encodeURIComponent(id)}/impersonate`, { method: "POST" }),
  };

  /** Being signed in as another person. */
  impersonation = {
    /** Goes back to being the person who started it, in the session they had. `signedOut` when that session is gone. */
    stop: () => this.request<{ success: boolean; signedOut: boolean }>("/api/auth/stop-impersonating", { method: "POST" }),
    /** Who signed in as whom, and when they stopped, newest first (`audit.read`). */
    log: (limit?: number) => this.request<ImpersonationEntry[]>(`/api/v1/admin/impersonations${limit ? `?limit=${limit}` : ""}`),
  };

  /**
   * Write audit log (admins only), newest first
   */
  audit = {
    tagWrites: (query: { tag?: string; principalId?: string; before?: number; limit?: number } = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) params.set(key, String(value));
      }
      return this.request<TagWriteAuditEntry[]>(`/api/v1/admin/audit/tag-writes?${params}`);
    },
  };

  /**
   * Gateway log lines (admins only), newest first. Kept in memory, so a restart clears them.
   */
  /**
   * API keys for programs (admins only). The secret is returned once, when the key is created.
   */
  apiKeys = {
    list: () => this.request<ApiKey[]>("/api/v1/admin/api-keys"),
    /** `roles` are role ids; `role` (a starter role's name) is the old way of naming one. */
    create: (data: { name: string; roles?: string[]; role?: Role; expiresInDays?: number }) =>
      this.request<CreatedApiKey>("/api/v1/admin/api-keys", { method: "POST", body: JSON.stringify(data) }),
    /** Stops the key working at once. The row stays, so the list still shows what it was. */
    revoke: (id: string) => this.request<void>(`/api/v1/admin/api-keys/${id}`, { method: "DELETE" }),
    /** Deletes the key for good (a key that works is revoked by it). A revoked key can be deleted too. */
    delete: (id: string) => this.request<void>(`/api/v1/admin/api-keys/${id}?permanent=true`, { method: "DELETE" }),
  };

  /**
   * Try a screen script without changing anything (admins only). Writes it asks for are reported, not applied.
   */
  scriptConsole = {
    /** A dry run (the default) changes nothing and reports what it would have; `dryRun: false` applies it. */
    run: (source: string, dryRun = true) => this.request<ScriptConsoleResult>("/api/v1/admin/script-console", { method: "POST", body: JSON.stringify({ source, dryRun }) }),
  };

  /**
   * Backup and restore the gateway (admins only). A backup is downloaded from `/api/v1/admin/backup` as a zip: the database
   * (`scadex.db`), the keys that protect saved passwords (`keys/`) and licence files copied into the licenses folder (`licenses/`).
   * A restore is staged here, from that zip or from a bare database file, and takes effect when the gateway next starts.
   */
  restore = {
    /** Whether a restore is waiting for the next start (`pending`), and what became of the last one: `state` is `none`, `staged`, `rejected` (with the `reason`) or `applied` (the previous database is kept at `keptAs`), at `at`. `files` is whether the waiting backup brings keys and licence files, which a bare database does not. */
    status: () => this.request<{ pending: boolean; stagedAt: string | null; state?: "none" | "staged" | "rejected" | "applied"; at?: string | null; keptAs?: string | null; reason?: string | null; files?: boolean }>("/api/v1/admin/restore"),
    /** Stages a backup zip or a bare database. A copy that was encrypted needs its `passphrase`, or the one saved in the settings. */
    stage: (file: Blob, passphrase?: string) =>
      this.request<{ pending: boolean }>("/api/v1/admin/restore", {
        method: "POST",
        body: file,
        headers: { "Content-Type": "application/octet-stream", ...(passphrase ? { "X-Backup-Passphrase": passphrase } : {}) },
      }),
    cancel: () => this.request<void>("/api/v1/admin/restore", { method: "DELETE" }),
  };

  /**
   * Automatic backups (admins only, a person and never an API key): when a backup is made, how many copies to keep, and where they are sent
   * (a folder, or S3 storage). A copy that leaves the machine is encrypted with the passphrase. Failures show in `status` and the run history.
   */
  backupSchedule = {
    /** The settings, the destinations, where the backups stand and the last runs, in one answer. */
    get: () => this.request<BackupScheduleState>("/api/v1/admin/backup-schedule"),
    save: (data: BackupScheduleInput) =>
      this.request<{ enabled: boolean; hasPassphrase: boolean }>("/api/v1/admin/backup-schedule", { method: "PUT", body: JSON.stringify(data) }),
    addDestination: (data: BackupDestinationInput) =>
      this.request<BackupDestination>("/api/v1/admin/backup-schedule/destinations", { method: "POST", body: JSON.stringify(data) }),
    updateDestination: (id: string, data: BackupDestinationInput) =>
      this.request<BackupDestination>(`/api/v1/admin/backup-schedule/destinations/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
    deleteDestination: (id: string) => this.request<void>(`/api/v1/admin/backup-schedule/destinations/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Reaches the destination as saved, writes a small file and removes it. Answers with how it went, never an error. */
    testDestination: (id: string) =>
      this.request<{ ok: boolean; message: string }>(`/api/v1/admin/backup-schedule/destinations/${encodeURIComponent(id)}/test`, { method: "POST" }),
    /** The copies held at a destination, newest first. */
    files: (id: string) => this.request<BackupFile[]>(`/api/v1/admin/backup-schedule/destinations/${encodeURIComponent(id)}/files`),
    /** Fetches a copy and stages it as a restore, which takes effect at the next start. An encrypted copy uses `passphrase`, or the saved one. */
    restoreFrom: (id: string, name: string, passphrase?: string) =>
      this.request<{ pending: boolean }>(`/api/v1/admin/backup-schedule/destinations/${encodeURIComponent(id)}/restore`, {
        method: "POST",
        body: JSON.stringify({ name, passphrase: passphrase || undefined }),
      }),
    /** Starts a backup now, to every destination switched on, and answers at once. Read `get()` for how it goes. */
    run: () => this.request<{ started: boolean }>("/api/v1/admin/backup-schedule/run", { method: "POST" }),
  };

  /**
   * Version control for the project data (engineers): the project is written out as text files in a git repository,
   * so changes can be compared, committed, branched and merged. Every action that moves files answers with the new
   * status, so a page can redraw from one reply. Diffs compare two refs, or a ref with the live data when `to` is left out.
   */
  versionControl = {
    status: () => this.request<VcStatus>(`${Client.versioningBase}/status`),
    /** Starts version control: makes the repository and commits the project as it is now. */
    init: () => this.request<VcActionResult>(`${Client.versioningBase}/init`, { timeoutMs: VC_LONG, method: "POST" }),
    commit: (message: string, paths?: string[]) =>
      this.request<VcActionResult>(`${Client.versioningBase}/commit`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ message, paths }) }),
    /** Puts files back as the last commit has them, live data included. No paths means everything. */
    discard: (paths?: string[]) =>
      this.request<VcActionResult>(`${Client.versioningBase}/discard`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ paths }) }),
    /** Files that differ between two refs; `mode: "merge-base"` compares `to` with where it left `from`, like a pull request. */
    changes: (query: { from?: string; to?: string; mode?: "direct" | "merge-base" } = {}) =>
      this.request<VcChange[]>(`${Client.versioningBase}/changes${Client.queryString(query)}`),
    diff: (path: string, query: { from?: string; to?: string; mode?: "direct" | "merge-base" } = {}) =>
      this.request<VcFileDiff>(`${Client.versioningBase}/diff${Client.queryString({ path, ...query })}`),
    log: (query: { ref?: string; limit?: number; skip?: number; path?: string } = {}) =>
      this.request<VcCommit[]>(`${Client.versioningBase}/log${Client.queryString(query)}`),
    commitDetail: (sha: string) => this.request<VcCommitDetail>(`${Client.versioningBase}/commits/${encodeURIComponent(sha)}`),
    branches: () => this.request<VcBranch[]>(`${Client.versioningBase}/branches`),
    createBranch: (name: string, options: { from?: string; checkout?: boolean } = {}) =>
      this.request<VcActionResult>(`${Client.versioningBase}/branches`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ name, ...options }) }),
    renameBranch: (name: string, newName: string) =>
      this.request<VcActionResult>(`${Client.versioningBase}/branches/rename`, { method: "POST", body: JSON.stringify({ name, newName }) }),
    deleteBranch: (name: string, force = false) =>
      this.request<VcActionResult>(`${Client.versioningBase}/branches${Client.queryString({ name, force: force || undefined })}`, { method: "DELETE" }),
    /** Switches to a branch, tag or commit and makes the live data match it. Refused while there are changes, unless `discard` says to drop them. */
    checkout: (ref: string, discard = false) =>
      this.request<VcActionResult>(`${Client.versioningBase}/checkout`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ ref, discard }) }),
    merge: (branch: string, options: { mode?: VcMergeMode; message?: string; allowUnrelated?: boolean } = {}) =>
      this.request<VcActionResult>(`${Client.versioningBase}/merge`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ branch, ...options }) }),
    revert: (sha: string) => this.request<VcActionResult>(`${Client.versioningBase}/revert`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ sha }) }),
    cherryPick: (sha: string) => this.request<VcActionResult>(`${Client.versioningBase}/cherry-pick`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ sha }) }),
    /** Gives up the merge, revert or cherry-pick that is waiting on conflicts. */
    abortOperation: () => this.request<VcActionResult>(`${Client.versioningBase}/operation/abort`, { timeoutMs: VC_LONG, method: "POST" }),
    /** Finishes it once every conflict is resolved. */
    continueOperation: (message?: string) =>
      this.request<VcActionResult>(`${Client.versioningBase}/operation/continue`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ message }) }),
    conflict: (path: string) => this.request<VcConflictFile>(`${Client.versioningBase}/conflict${Client.queryString({ path })}`),
    resolveConflict: (path: string, resolution: VcResolution, content?: string) =>
      this.request<VcActionResult>(`${Client.versioningBase}/conflict/resolve`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify({ path, resolution, content }) }),
    remote: () => this.request<VcRemote | null>(`${Client.versioningBase}/remote`),
    setRemote: (input: VcRemoteInput) => this.request<VcRemote>(`${Client.versioningBase}/remote`, { method: "PUT", body: JSON.stringify(input) }),
    removeRemote: () => this.request<void>(`${Client.versioningBase}/remote`, { method: "DELETE" }),
    fetch: () => this.request<VcActionResult>(`${Client.versioningBase}/fetch`, { timeoutMs: VC_LONG, method: "POST" }),
    pull: (options: { allowUnrelated?: boolean } = {}) =>
      this.request<VcActionResult>(`${Client.versioningBase}/pull`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify(options) }),
    push: (options: { setUpstream?: boolean; force?: boolean } = {}) =>
      this.request<VcActionResult>(`${Client.versioningBase}/push`, { timeoutMs: VC_LONG, method: "POST", body: JSON.stringify(options) }),
  };

  /**
   * Alarm notification pipelines (admins only): who is told when an alarm goes active, is acknowledged or clears.
   */
  /** Event streams (admins only): batches of tag changes sent to a webhook or written to an InfluxDB connection. */
  eventStreams = {
    list: () => this.request<EventStream[]>("/api/v1/admin/event-streams"),
    create: (data: EventStreamInput) => this.request<EventStream>("/api/v1/admin/event-streams", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: EventStreamInput) => this.request<EventStream>(`/api/v1/admin/event-streams/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/admin/event-streams/${id}`, { method: "DELETE" }),
    /** Sends one made-up change and says how it went. */
    test: (id: string) =>
      this.request<{ status: EventStreamDeliveryStatus; detail: string | null; destination: string }>(`/api/v1/admin/event-streams/${id}/test`, { method: "POST" }),
    deliveries: (limit = 100) => this.request<EventStreamDelivery[]>(`/api/v1/admin/event-streams/deliveries?limit=${limit}`),
  };

  alarmPipelines = {
    list: () => this.request<AlarmPipeline[]>("/api/v1/admin/alarm-pipelines"),
    create: (data: AlarmPipelineInput) =>
      this.request<AlarmPipeline>("/api/v1/admin/alarm-pipelines", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: AlarmPipelineInput) =>
      this.request<AlarmPipeline>(`/api/v1/admin/alarm-pipelines/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/admin/alarm-pipelines/${id}`, { method: "DELETE" }),
    /** Sends a made-up alarm to the receiver and says how it went. */
    test: (id: string) =>
      this.request<{ status: "sent" | "failed"; detail: string | null }>(`/api/v1/admin/alarm-pipelines/${id}/test`, { method: "POST" }),
    deliveries: (limit = 100) => this.request<AlarmPipelineDelivery[]>(`/api/v1/admin/alarm-pipelines/deliveries?limit=${limit}`),
  };

  /**
   * Saved reports: tags, a window and an interval, shared by everyone. Running one is a historian query.
   */
  reports = {
    list: () => this.request<Report[]>("/api/v1/reports"),
    get: (id: string) => this.request<Report>(`/api/v1/reports/${id}`),
    create: (data: ReportInput) => this.request<Report>("/api/v1/reports", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: ReportInput) => this.request<Report>(`/api/v1/reports/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/reports/${id}`, { method: "DELETE" }),
  };

  /**
   * Dashboards: pages of panels shown with live and recorded data. Anyone may read; an engineer writes. A panel that
   * queries a database runs its saved query on the gateway, so a viewer never sends SQL.
   */
  dashboards = {
    list: () => this.request<DashboardSummary[]>("/api/v1/dashboards"),
    get: (id: string) => this.request<DashboardRecord>(`/api/v1/dashboards/${encodeURIComponent(id)}`),
    create: (data: DashboardInput) => this.request<DashboardRecord>("/api/v1/dashboards", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: DashboardUpdate) =>
      this.request<DashboardRecord>(`/api/v1/dashboards/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/dashboards/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Runs the saved query of one panel (any signed-in user). */
    query: (id: string, request: StoredQueryRequest) =>
      this.request<SqlQueryResult>(`/api/v1/dashboards/${encodeURIComponent(id)}/query`, { method: "POST", body: JSON.stringify(request), timeoutMs: 45_000 }),
    /** Runs SQL that is not saved yet, for the editor (engineers). Read-only SQL only. */
    preview: (request: SqlPreviewRequest) =>
      this.request<SqlQueryResult>("/api/v1/dashboards/query/preview", { method: "POST", body: JSON.stringify(request), timeoutMs: 45_000 }),
    /** The database connections a query can use (engineers). */
    connections: () => this.request<DashboardConnection[]>("/api/v1/dashboards/connections"),
    /** The tables and columns of a connection, for the query editor's picker (engineers). */
    schema: (connectionId: string) => this.request<DatabaseSchema>(`/api/v1/dashboards/connections/${encodeURIComponent(connectionId)}/schema`, { timeoutMs: 45_000 }),
  };

  /**
   * Named queries: SQL kept on the gateway and run by name, the caller giving only the values of its parameters. An engineer
   * writes them; who may run one is part of the query (a role, or `public`, which an administrator alone may set).
   */
  queries = {
    list: () => this.request<NamedQuery[]>("/api/v1/queries"),
    get: (id: string) => this.request<NamedQuery>(`/api/v1/queries/${encodeURIComponent(id)}`),
    create: (data: NamedQueryInput) => this.request<NamedQuery>("/api/v1/queries", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: NamedQueryInput) =>
      this.request<NamedQuery>(`/api/v1/queries/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/queries/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Runs a query as it stands in the editor, saved or not. An update runs in a transaction that is rolled back. */
    test: (request: NamedQueryTestRequest) =>
      this.request<NamedQueryResult>("/api/v1/queries/test", { method: "POST", body: JSON.stringify(request), timeoutMs: 45_000 }),
    /** Runs a saved query by name, as the signed-in user (or the API key). */
    run: (name: string, params?: Record<string, string | number | boolean | null>) =>
      this.request<NamedQueryResult>(`/api/v1/queries/${encodeURIComponent(name)}/run`, { method: "POST", body: JSON.stringify({ params: params ?? {} }), timeoutMs: 45_000 }),
  };

  /** What this gateway tells the one that collects check-ins, and whether it arrived (admins only). */
  callHome = {
    get: () => this.request<CallHomeStatus>("/api/v1/admin/call-home"),
    /** Checks in now. The gateway answers 409 when call home is turned off. */
    send: () => this.request<CallHomeStatus>("/api/v1/admin/call-home/send", { method: "POST", timeoutMs: 30_000 }),
  };

  /**
   * The gateway's licence. Anyone signed in may read it (the trial's countdown is shown to all); importing a file, redeeming a code
   * and the activation request are administrators' only: a person, or a program holding an admin API key. Giving an ended trial its
   * time back is not here on purpose: it is a button in the dashboard for a person, and the gateway refuses an API key.
   */
  licensing = {
    get: () => this.request<LicensingStatus>("/api/v1/licensing"),
    /** Takes a licence file, as its JSON or the armored block. It applies at once: no restart. A file for another installation answers `accepted: false` with the reason. */
    import: (license: string) => this.request<LicenseImportResult>("/api/v1/licensing/import", { method: "POST", body: JSON.stringify({ license }) }),
    /**
     * Redeems a code at the licensing service and takes the licence it returns: a new licence for this installation, or more on the one it has. The
     * gateway has to reach the service (it answers 502 with the reason when it can't); `customer` is who a new licence is for.
     */
    redeem: (code: string, customer?: string) =>
      this.request<LicenseRedeemResult>("/api/v1/licensing/redeem", { method: "POST", body: JSON.stringify({ code, customer }), timeoutMs: 45_000 }),
    /** Asks the licensing service now whether there is a newer version of this installation's licence, and takes it. */
    fetch: () => this.request<LicenseFetchResult>("/api/v1/licensing/fetch", { method: "POST", timeoutMs: 45_000 }),
    activationRequest: () => this.request<ActivationRequest>("/api/v1/licensing/activation-request"),
  };

  /**
   * The licensing service's staff routes: issuing licences, making vouchers, registering vendors and their keys, the revocation list and the ledger.
   * The module (io.scadex.licensing) runs on the company's collector gateway only; these fail with HTTP 404 anywhere else. All but `health` are an
   * administrator's. Its errors come as `{error: {code, message, fields?, retryAfterSeconds?}}`, and `ScadexApiError.message` carries the sentence.
   * Codes and keys that are made are answered once: nothing here keeps them, and nothing in the service can list them again.
   */
  licensingService = {
    /** Whether the service can sign a licence right now. */
    health: () => this.request<ServiceHealth>(`${this.driverBase(MODULE_IDS.licensing)}/health`),
    licences: {
      /** The licences, newest first. A number is the limit, as before; or filter by state, batch and a search. */
      list: (query: number | ServiceLicenceQuery = {}) =>
        this.request<{ licences: ServiceLicenceRow[] }>(
          `${this.driverBase(MODULE_IDS.licensing)}/staff/licences${Client.queryString(typeof query === "number" ? { limit: query } : { ...query })}`,
        ).then(answer => answer.licences),
      /** Issues a licence for an installation (or `*`, internal only) and answers with its signed file. */
      issue: (licence: ServiceLicenceInput) =>
        this.request<ServiceIssued>(`${this.driverBase(MODULE_IDS.licensing)}/staff/licences`, { method: "POST", body: JSON.stringify(licence) }),
      /** Makes licences nobody has claimed yet, each with an activation code. The codes are answered once: show them once. */
      create: (licences: ServiceUnclaimedInput) =>
        this.request<ServiceUnclaimedIssued>(`${this.driverBase(MODULE_IDS.licensing)}/staff/licences`, { method: "POST", body: JSON.stringify(licences) }),
      /** Changes a licence: a new version, signed whole (none for a licence not claimed yet). */
      edit: (licenceId: string, changes: ServiceLicenceEdit) =>
        this.request<ServiceEdited>(`${this.driverBase(MODULE_IDS.licensing)}/staff/licences/${encodeURIComponent(licenceId)}`, { method: "PUT", body: JSON.stringify(changes) }),
      /** A new activation code for a licence nobody has claimed yet (409 `claimed` otherwise). Answered once. */
      newCode: (licenceId: string) =>
        this.request<ServiceActivationCode>(`${this.driverBase(MODULE_IDS.licensing)}/staff/licences/${encodeURIComponent(licenceId)}/code`, { method: "POST" }),
    },
    vouchers: {
      /** The vouchers, newest first, of one batch or of all. */
      list: (query: { batch?: string; limit?: number } = {}) =>
        this.request<{ vouchers: ServiceVoucherRow[] }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vouchers${Client.queryString(query)}`).then(answer => answer.vouchers),
      /** Makes a batch. The answer holds the codes, which are not kept anywhere a person can read them: show them once. */
      mint: (batch: ServiceMintInput) =>
        this.request<ServiceMinted>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vouchers`, { method: "POST", body: JSON.stringify(batch) }),
    },
    vendors: {
      list: () => this.request<{ vendors: ServiceVendor[] }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vendors`).then(answer => answer.vendors),
      create: (vendor: ServiceVendorInput) =>
        this.request<ServiceVendorCreated>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vendors`, { method: "POST", body: JSON.stringify(vendor) }),
      /** Suspends a vendor, or lets it work again. */
      setStatus: (id: string, status: ServiceVendorStatus) =>
        this.request<{ status: ServiceVendorStatus }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vendors/${encodeURIComponent(id)}/status`, { method: "POST", body: JSON.stringify({ status }) }),
      keys: {
        list: (id: string) =>
          this.request<{ keys: ServiceVendorKey[] }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vendors/${encodeURIComponent(id)}/keys`).then(answer => answer.keys),
        /** Makes a key for a vendor. It is answered once: only a hash is kept. */
        mint: (id: string, key: ServiceKeyInput = {}) =>
          this.request<ServiceMintedKey>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vendors/${encodeURIComponent(id)}/keys`, { method: "POST", body: JSON.stringify(key) }),
        revoke: (id: string, keyId: string) =>
          this.request<{ revoked: boolean }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/vendors/${encodeURIComponent(id)}/keys/${encodeURIComponent(keyId)}`, { method: "DELETE" }),
      },
    },
    revocations: {
      /** The list that is up now, or null when none has been put up. */
      get: () => this.request<{ list: ServiceRevocationList | null }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/revocations`).then(answer => answer.list),
      /** Puts up a newer list, as the text of the file `licensetool revocations` made. 409 `older_list` when it is not newer than the one up, 400 when it is no list. */
      put: (list: string) =>
        this.request<ServiceRevocationList>(`${this.driverBase(MODULE_IDS.licensing)}/staff/revocations`, { method: "PUT", body: JSON.stringify({ list }) }),
    },
    ledger: {
      /** What was done, newest first, optionally by one actor. */
      list: (query: { limit?: number; actor?: string } = {}) =>
        this.request<{ ledger: ServiceLedgerRow[] }>(`${this.driverBase(MODULE_IDS.licensing)}/staff/ledger${Client.queryString(query)}`).then(answer => answer.ledger),
    },
  };

  /** The providers a person can sign in with, for the login page. Needs no sign-in. Names only. */
  loginProviders = () => this.request<{ id: string; name: string }[]>("/api/auth/idp");

  /**
   * Outside sign-in providers (admins only).
   */
  identityProviders = {
    list: () => this.request<IdentityProvider[]>("/api/v1/admin/identity-providers"),
    create: (data: IdentityProviderInput) =>
      this.request<IdentityProvider>("/api/v1/admin/identity-providers", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: IdentityProviderInput) =>
      this.request<IdentityProvider>(`/api/v1/admin/identity-providers/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/admin/identity-providers/${id}`, { method: "DELETE" }),
    /** Asks the provider for its settings, so a wrong address shows up before anyone signs in. */
    test: (id: string) =>
      this.request<{ ok: boolean; error?: string; authorizationEndpoint?: string }>(`/api/v1/admin/identity-providers/${id}/test`, { method: "POST" }),
  };

  /**
   * Who is asking: a person's session or an API key, the roles it holds and what they add up to. `permissions` has every capability
   * held anywhere; `can(permissions, capability, path?)` reads it.
   */
  whoami = () => this.request<WhoAmI>("/api/v1/whoami");

  /**
   * Roles and what they allow (`role.manage`; the lists also with `user.manage`). A role is rules: allow or deny, a capability, a
   * scope. A deny wins over any allow, and a capability with no allow is refused.
   */
  roles = {
    /** Every capability the gateway knows, with the group it belongs to and what it allows. */
    capabilities: () => this.request<{ capabilities: Capability[] }>("/api/v1/admin/permissions").then(answer => answer.capabilities),
    list: () => this.request<GatewayRole[]>("/api/v1/admin/roles"),
    get: (id: string) => this.request<GatewayRole>(`/api/v1/admin/roles/${encodeURIComponent(id)}`),
    create: (data: GatewayRoleInput) =>
      this.request<GatewayRole>("/api/v1/admin/roles", { method: "POST", body: JSON.stringify(data) }),
    /** Replaces the name, the description, every rule, and the colour when one is given. */
    update: (id: string, data: Omit<GatewayRoleInput, "copyFrom">) =>
      this.request<GatewayRole>(`/api/v1/admin/roles/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
    /**
     * Puts the roles in this order, highest first: every role id once. Someone below the top can only move the roles below their own
     * highest, so the ones at and above it must keep their places. Returns the list as it now stands.
     */
    reorder: (ids: string[]) =>
      this.request<GatewayRole[]>("/api/v1/admin/roles/order", { method: "PUT", body: JSON.stringify({ ids }) }),
    /** Refused while people or keys hold the role, unless `unassign` takes it from them first. */
    delete: (id: string, opts: { unassign?: boolean } = {}) =>
      this.request<void>(`/api/v1/admin/roles/${encodeURIComponent(id)}${opts.unassign ? "?unassign=true" : ""}`, { method: "DELETE" }),
    /** Whether a person or a key may use a capability, optionally at a tag path, and which rule decided it. */
    check: (query: AccessCheckQuery) => {
      const params = new URLSearchParams();
      if (query.userId) params.set("userId", query.userId);
      if (query.keyId) params.set("keyId", query.keyId);
      params.set("capability", query.capability);
      if (query.path) params.set("path", query.path);
      return this.request<AccessCheck>(`/api/v1/admin/access/check?${params}`);
    },
    /**
     * What a role (on its own), a person or a key comes to, capability by capability, resolved by the gateway from the rules as they
     * are stored: allowed, limited, denied, not allowed, or refused. Name exactly one of `roleId`, `userId`, `keyId`.
     */
    effective: (query: { roleId?: string; userId?: string; keyId?: string }) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) if (value) params.set(key, value);
      return this.request<AccessEffective>(`/api/v1/admin/access/effective?${params}`);
    },
    /** What every role says about one tag (`[Provider]Path.To.Node`), a folder's branch included: its rules there, wider and narrower. */
    tagAccess: (path: string) => this.request<TagAccess>(`/api/v1/admin/access/tag?${new URLSearchParams({ path })}`),
    /** Replaces every rule whose scope is exactly this tag, across all roles; rules at other scopes stay. `role.manage`. */
    setTagAccess: (path: string, rules: TagAccessRuleInput[]) =>
      this.request<TagAccess>("/api/v1/admin/access/tag", { method: "PUT", body: JSON.stringify({ path, rules }) }),
  };

  /** The open live connections and what each has done (admins only). */
  clients = {
    list: () => this.request<{ at: string; clients: GatewayClient[] }>("/api/v1/admin/clients"),
    subscriptions: (id: string) =>
      this.request<{ at: string; subscriptions: GatewayClientSubscription[] }>(`/api/v1/admin/clients/${encodeURIComponent(id)}/subscriptions`),
  };

  /**
   * Outside databases the gateway connects to (admins only).
   */
  databases = {
    engines: () => this.request<DatabaseEngineInfo[]>("/api/v1/admin/databases/engines"),
    list: () => this.request<DatabaseConnection[]>("/api/v1/admin/databases"),
    create: (data: DatabaseConnectionInput) =>
      this.request<DatabaseConnection>("/api/v1/admin/databases", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: DatabaseConnectionInput) =>
      this.request<DatabaseConnection>(`/api/v1/admin/databases/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/admin/databases/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Signs in with the settings as given, saved or not. With an id, a blank password means the saved one. */
    test: (data: Partial<DatabaseConnectionInput> & { id?: string }) =>
      this.request<DatabaseStatus>("/api/v1/admin/databases/test", { method: "POST", body: JSON.stringify(data) }),
    /** Checks a saved connection again now rather than at its next turn. */
    check: (id: string) => this.request<void>(`/api/v1/admin/databases/${encodeURIComponent(id)}/check`, { method: "POST" }),
  };

  /**
   * Where each kind of record is kept (admins only).
   */
  storage = {
    list: () => this.request<StorageRoute[]>("/api/v1/admin/storage"),
    set: (kind: StorageRoute["kind"], connectionId: string | null) =>
      this.request<StorageRoute[]>(`/api/v1/admin/storage/${kind}`, { method: "PUT", body: JSON.stringify({ connectionId }) }),
  };

  diagnostics = {
    get: () => this.request<GatewayDiagnostics>("/api/v1/admin/diagnostics"),
    /** Whether the gateway takes tag values, and what is wrong with its event store if anything. */
    health: () => this.request<RuntimeHealth>("/api/v1/runtime/health"),
  };

  logs = {
    list: (query: { level?: string; search?: string; before?: number; limit?: number } = {}) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined && value !== "") params.set(key, String(value));
      }
      return this.request<GatewayLogEntry[]>(`/api/v1/admin/logs?${params}`);
    },
  };

  /**
   * Views API
   */
  views = {
    /** Views of both types, newest first. `withBody` adds the components of visual views. */
    list: (withBody?: boolean, type?: ViewType) => {
      const query = new URLSearchParams({ ...(withBody ? { withBody: "true" } : {}), ...(type ? { type } : {}) }).toString();
      return this.request<Screen[]>(`/api/v1/views${query ? `?${query}` : ""}`);
    },
    get: (id: string) => this.request<Screen>(`/api/v1/views/${id}`),
    /** A new view, visual unless `type` is "code" (which needs `files`, with an `index.tsx`). */
    create: (data: { name: string; type?: ViewType; description?: string; meta?: string; folder?: string; files?: Record<string, string> }) =>
      this.request<Screen>("/api/v1/views", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: { name?: string; description?: string; meta?: string; folder?: string }) =>
      this.request<Screen>(`/api/v1/views/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) =>
      this.request<void>(`/api/v1/views/${id}`, { method: "DELETE" }),
    /**
     * Saves a view in one step: `components` for a visual view, `files` for a code view. Say which version you started from; if
     * someone else saved since, this throws a `ScadexApiError` with status 409 whose body carries `current`, the view as it is now.
     * `force` overwrites. A code view needs `baseUpdatedAt`, and saving it saves the draft: see `publish`.
     */
    save: (id: string, data: { name?: string; description?: string; folder?: string; meta?: string; components?: ScreenComponentPayload[]; files?: Record<string, string>; baseUpdatedAt?: string; force?: boolean }) =>
      this.request<Screen>(`/api/v1/views/${id}`, { method: "PUT", body: JSON.stringify(data) }),
    /** What operators run of a code view. */
    release: (id: string) => this.request<ViewRelease>(`/api/v1/views/${id}/release`),
    /** Publishes a code view's draft as compiled by the caller. Only a signed-in person may: an API key gets 403 `NEEDS_PERSON`. */
    publish: (id: string, data: { baseUpdatedAt: string; code: string; css: string; compiler: string }) =>
      this.request<{ version: number; hash: string; sourceHash: string }>(`/api/v1/views/${id}/releases`, { method: "POST", body: JSON.stringify(data) }),
    /** Takes a code view away from operators. The draft stays. */
    withdraw: (id: string) => this.request<void>(`/api/v1/views/${id}/release`, { method: "DELETE" }),
    /** Says this person has the screen open, and returns the others who do. Call about every 15 seconds. */
    presence: (id: string) => this.request<{ editors: ScreenEditor[] }>(`/api/v1/views/${id}/presence`, { method: "POST" }),
    /** Says this person closed the editor. */
    leave: (id: string) => this.request<void>(`/api/v1/views/${id}/presence`, { method: "DELETE" }),
    /**
     * Which views are on a screen right now, on the most screens first, with who is signed in there. For whoever makes views. The dashboard's
     * and the full screen viewer report what they show; a page of your own that shows a view does with `opened`.
     */
    open: () => this.request<{ views: OpenView[] }>("/api/v1/views/open").then(answer => answer.views),
    /** Says this page shows the view. Call about every 15 seconds; `tab` is any text that tells this page from the person's others. */
    opened: (id: string, tab: string) => this.request<void>(`/api/v1/views/${id}/open`, { method: "POST", body: JSON.stringify({ tab }) }),
    /** Says this page went on to something else. A page that just stops reporting is forgotten after 45 seconds. */
    closed: (id: string, tab: string) => this.request<void>(`/api/v1/views/${id}/open`, { method: "DELETE", body: JSON.stringify({ tab }) }),
    replaceComponents: (id: string, components: ScreenComponentPayload[]) =>
      this.request<unknown[]>(`/api/v1/views/${id}/components`, {
        method: "PUT",
        body: JSON.stringify(components),
      }),
    folders: {
      list: () => this.request<string[]>("/api/v1/views/folders"),
      create: (folderPath: string) =>
        this.request<{ path: string }>("/api/v1/views/folders", { method: "POST", body: JSON.stringify({ path: folderPath }) }),
    },
  };

  /** @deprecated Use `views` instead. */
  get screens() { return this.views; }

  /**
   * UDT API
   */
  udt = {
    types: {
      list: () => this.request<UdtType[]>("/api/v1/udt/types").then(types => types.map(type => this.normalizeUdtType(type))),
      get: (id: string) => this.request<UdtType>(`/api/v1/udt/types/${id}`).then(type => this.normalizeUdtType(type)),
      create: (data: { path: string; name: string; documentation?: string; rootMemberKey?: string | null; parentTypePath?: string; enabled?: boolean; parameters?: UdtParameter[]; members?: UdtMember[] }) =>
        this.request<UdtType>("/api/v1/udt/types", { method: "POST", body: JSON.stringify(this.neutralUdtPayload(data)) })
          .then(type => this.normalizeUdtType(type)),
      /** `parentTypePath` names the type this one extends; an empty string makes the type stand alone, and leaving it out changes nothing. */
      update: (id: string, data: { name?: string; documentation?: string; parentTypePath?: string; enabled?: boolean; parameters?: UdtParameter[]; members?: UdtMember[] }) =>
        this.request<UdtType>(`/api/v1/udt/types/${id}`, { method: "PATCH", body: JSON.stringify(this.neutralUdtPayload(data)) })
          .then(type => this.normalizeUdtType(type)),
      delete: (id: string) =>
        this.request<void>(`/api/v1/udt/types/${id}`, { method: "DELETE" }),
      move: (id: string, newParentPath: string | null) =>
        this.request<UdtType>(`/api/v1/udt/types/${id}/move`, { method: "POST", body: JSON.stringify({ newParentPath }) })
          .then(type => this.normalizeUdtType(type)),
      export: (path: string) =>
        this.request<UdtTypeExportDto>(`/api/v1/udt/types/export?path=${encodeURIComponent(path)}`),
      importTypes: (targetPath: string, data: UdtTypeExportDto) =>
        this.request<void>("/api/v1/udt/types/import", { method: "POST", body: JSON.stringify({ targetPath, data: this.neutralUdtExport(data) }) }),
    },
    instances: {
      list: () => this.request<UdtInstance[]>("/api/v1/udt/instances").then(instances => instances.map(instance => this.normalizeUdtInstance(instance))),
      get: (id: string) => this.request<UdtInstance>(`/api/v1/udt/instances/${id}`).then(instance => this.normalizeUdtInstance(instance)),
      create: (data: { typeId: string; tagPath: string; parameters?: Record<string, string> }) =>
        this.request<UdtInstance>("/api/v1/udt/instances", { method: "POST", body: JSON.stringify(data) }).then(instance => this.normalizeUdtInstance(instance)),
      update: (id: string, data: { parameters?: Record<string, string> }) =>
        this.request<UdtInstance>(`/api/v1/udt/instances/${id}`, { method: "PATCH", body: JSON.stringify(data) }).then(instance => this.normalizeUdtInstance(instance)),
      sync: (id: string) =>
        this.request<UdtInstance>(`/api/v1/udt/instances/${id}/sync`, { method: "POST" }).then(instance => this.normalizeUdtInstance(instance)),
      delete: (id: string) =>
        this.request<void>(`/api/v1/udt/instances/${id}`, { method: "DELETE" }),
    },
    folders: {
      create: (path: string) =>
        this.request<void>("/api/v1/udt/folders", { method: "POST", body: JSON.stringify({ path }) }),
      rename: (path: string, newName: string) =>
        this.request<void>(`/api/v1/udt/folders/${encodeURIComponent(path)}`, { method: "PATCH", body: JSON.stringify({ newName }) }),
      delete: (path: string) =>
        this.request<void>(`/api/v1/udt/folders/${encodeURIComponent(path)}`, { method: "DELETE" }),
      /** Moves a type folder and everything in it under another type folder (null: the top of Types). */
      move: (path: string, newParentPath: string | null) =>
        this.request<{ path: string }>("/api/v1/udt/folders/move", { method: "POST", body: JSON.stringify({ path, newParentPath }) }),
    },
  };

  /**
   * Preferences API
   */
  prefs = {
    get: () => this.request<UserPrefs>("/api/v1/preferences"),
    update: (data: Partial<UserPrefs>) =>
      this.request<UserPrefs>("/api/v1/preferences", { method: "PATCH", body: JSON.stringify(data) }),
  };

  /**
   * App Settings API
   */
  startScreens = {
    /** The entries this user may see. `all` lists every entry and needs the engineer role. */
    list: (all = false) => this.request<StartScreenList>(`/api/v1/start-screens${all ? "?all=true" : ""}`),
    create: (data: StartScreenInput & { name: string; viewId: string }) =>
      this.request<StartScreen>("/api/v1/start-screens", { method: "POST", body: JSON.stringify(data) }),
    update: (id: string, data: StartScreenInput) =>
      this.request<StartScreen>(`/api/v1/start-screens/${id}`, { method: "PATCH", body: JSON.stringify(data) }),
    delete: (id: string) => this.request<void>(`/api/v1/start-screens/${id}`, { method: "DELETE" }),
    reorder: (ids: string[]) =>
      this.request<StartScreen[]>("/api/v1/start-screens/order", { method: "PUT", body: JSON.stringify({ ids }) }),
    /** The signed-in user's own default (empty string clears) and launch behaviour. */
    setMine: (data: { startScreenId?: string; openOnLaunch?: "default" | "on" | "off" }) =>
      this.request<StartScreenList>("/api/v1/start-screens/me", { method: "PUT", body: JSON.stringify(data) }),
  };

  appSettings = {
    get: () => this.request<AppSettings>("/api/v1/app-settings"),
    update: (data: Partial<AppSettings> & { projectDir?: string | null }) =>
      this.request<AppSettings>("/api/v1/app-settings", { method: "PATCH", body: JSON.stringify(data) }),
  };

  /**
   * Admin API
   */
  admin = {
    checkSetup: () =>
      this.request<{ needsSetup: boolean; setupTokenRequired?: boolean }>("/api/v1/admin/setup"),
  };
}

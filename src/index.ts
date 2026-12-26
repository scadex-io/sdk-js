/**
 * SCADEX SDK - Framework-agnostic connector to SCADEX Gateway
 * Uses better-auth for authentication
 */

// Export auth primitives
export { createAuthClient, getAccessToken, isAuthenticated } from "./client/auth.js";
export type { AuthClient } from "./client/auth.js";

// Export client classes
export { ScadexClient } from "./client/scadex-client.js";
export { Client, MODULE_IDS, ScadexApiError } from "./client/rest.js";
export { WebSocketManager, applyAlarmFrame, ReplayModeError, REPLAY_ON_MESSAGE, GATEWAY_TIME_TAG } from "./client/websocket.js";
export type {
  TagValueMessage,
  ReplayMessage,
  ReplayReadOptions,
  ReplayResolution,
  ReplayOptions,
  ReplayState,
  ReplayStatusMessage,
  ReplayValueMessage,
  ReplayAlarmMessage,
  ReplayModeState,
  ReplayPhase,
  ReplayNotice,
  ReplayBlocked,
  WsState,
  ScreenDirectives,
  ScreenEventInput,
  ScreenEventResult,
} from "./client/websocket.js";

// Export types
// What modules put in the dashboard and keep in the gateway (contract 1.11)
export type {
  ModuleNavTone, ModuleNavBadge, ModuleNavItem, ModuleNavPlacement, ModuleNavSection, ModuleUi, ModuleUiList,
  ModuleDocument, ModuleDocumentOp, ModuleDocumentFilter, ModuleDocumentQuery, ModuleDocumentPage, ModuleCollectionInfo, ModuleCollections,
  ModuleAsset, ModuleAssetList, ModuleUiUser, ModuleLocation, ModuleApi, ModuleDocumentsClient, ModuleAssetsClient,
} from "./types/module-ui.js";
// What each module costs the gateway
export type { ModuleUsagePoint, ModuleUsageTotals, ModuleUsageView, GatewayUsage, ModuleUsageSnapshot } from "./types/module-usage.js";

export type {
  Tag,
  TagTree,
  TagIndexRow,
  OpcuaServer as Server,
  MqttServer,
  MqttProtocolVersion,
  User,
  Screen,
  View,
  ViewType,
  ViewLive,
  ViewRelease,
  UdtType,
  UdtInstance,
  UdtParameter,
  UdtAlarmConfig,
  UdtMember,
  UdtMemberOverrides,
  UserPrefs,
  AppSettings,
  StartScreen,
  StartScreenInput,
  StartScreenList,
  StartScreenRole,
  AuthToken,
  LoginCredentials,
  WebSocketMessage,
  TagExportEntry,
  TagExportDto,
  UdtTypeExportEntry,
  UdtTypeExportDto,
  ConnectionTagEntry,
  GatewayStatus,
  OpcuaServerStatus,
  MqttServerStatus,
  OpcUaBrowseNode,
  OpcUaBrowseResult,
  OpcUaNodeValue,
  MqttTopicEntry,
  GatewayModule,
  GatewayModuleEndpoint,
  DriverConfigurationFieldType,
  DriverConfigurationOption,
  DriverConfigurationField,
  DriverExperienceDescriptor,
  DriverConnection,
  DriverConnectionInput,
  DriverConnectionUpdate,
  DriverConnectionTestResult,
  DriverBrowseItem,
  DriverBrowseResult,
  DriverTagProposal,
  DriverTagCreated,
  DriverLinkedTag,
  DriverSetup,
  Alarm,
  AlarmCondition,
  AlarmState,
  AlarmInput,
  AlarmEvent,
  AlarmHistoryQuery,
  AlarmHistoryPage,
  AlarmFrame,
  HistorianStatus,
  HistorianSettings,
  HistorianCleanup,
  TagHistoryConfig,
  HistorySampleMode,
  HistoryDeadbandStyle,
  HistoryDeadbandMode,
  HistorySettings,
  HistoryStore,
  HistoryStoreSettings,
  HistoryStoreWriter,
  HistoryTarget,
  HistorianPointsPage,
  HistorianBucket,
} from "./types/index.js";

export type {
  BrokerState, BrokerPublishingState, BrokerStatus, BrokerSettings, BrokerSettingsInput, BrokerPublishing, BrokerPublishingInput, BrokerUser, BrokerUserInput,
  BrokerUserUpdate, BrokerClient, BrokerRefusal, BrokerClients, BrokerCertificate, BrokerTls,
} from "./types/mqtt-broker.js";
export type {
  ModbusServerState, ModbusServerArea, ModbusServerByteOrder, ModbusServerDataType, ModbusServerRowState, ModbusServerStatus, ModbusServerSettings,
  ModbusServerSettingsInput, ModbusServerRow, ModbusServerRowInput, ModbusServerLayoutInput, ModbusServerClient,
} from "./types/modbus-server.js";
export type { CronAction, CronOutcome, CronTrigger, CronRunTrigger, CronTriggerKind, CronIntervalMode, CronTagChangeOn, CronAlarmEventKind, CronRecordPolicy, CronHealth, CronJobState, CronJobTrigger, CronRunSummary, CronRun, CronJob, CronJobInput, CronStatus, CronRunsPage, CronPreview, CronMessageResult } from "./types/index.js";
export type { TagWriteAuditEntry, GatewayLogEntry, GatewayDiagnostics, RuntimeHealth, EventStoreProblem, ScriptConsoleResult, IdentityProvider, IdentityProviderInput, ScreenEditor, OpenView, Report, ReportInput, AlarmPipeline, AlarmPipelineInput, AlarmPipelineDelivery, EventStream, EventStreamInput, EventStreamDelivery, EventStreamDeliveryStatus, EventStreamDestination, ApiKey, CreatedApiKey } from "./types/index.js";
export type { GatewayClient, GatewayClientSubscription } from "./types/index.js";
export type { DatabaseEngineId, DatabaseEngineInfo, DatabaseStatus, DatabaseConnection, DatabaseConnectionInput, StorageRoute } from "./types/index.js";
export type { ModuleState, ModuleLogLevel, ModuleLogEntry, ModuleLogPage, ModuleLogQuery, ModuleInstallResult, ModuleRemoveResult } from "./types/index.js";
export type {
  VcArea, VcChangeStatus, VcConflictKind, VcChange, VcRef, VcCommit, VcOperation, VcRemote, VcUpstream, VcStatus, VcApplyResult,
  VcActionResult, VcBranch, VcFileDiff, VcCommitDetail, VcConflictFile, VcResolution, VcMergeMode, VcRemoteInput,
} from "./types/version-control.js";
export type {
  DashboardConnection, DashboardInput, DashboardRecord, DashboardSummary, DashboardUpdate, DatabaseSchema, QueryColumnType,
  SqlPreviewRequest, SqlQueryResult, StoredQueryRequest,
} from "./types/dashboards.js";
export type {
  CallHomeState, CallHomeStatus, NamedQuery, NamedQueryAccess, NamedQueryActivity, NamedQueryChanged, NamedQueryInput, NamedQueryKind,
  NamedQueryParameter, NamedQueryParameterType, NamedQueryResult, NamedQueryRows, NamedQueryTestRequest,
} from "./types/queries.js";
export type {
  ActivationRequest, LicenseEntitlement, LicenseFetchResult, LicenseFileInfo, LicenseImportResult, LicenseKind, LicenseOnlineStatus, LicenseRedeemResult,
  LicenseRevocations, LicenseState, LicensingStatus, ModuleTrial,
} from "./types/licensing.js";
export type {
  ServiceActivationCode, ServiceEdited, ServiceEntitlementInput, ServiceEntitlementRow, ServiceErrorBody, ServiceHealth, ServiceIssued, ServiceKeyInput, ServiceLedgerRow,
  ServiceLicenceEdit, ServiceLicenceInput, ServiceLicenceKind, ServiceLicenceQuery, ServiceLicenceState, ServiceUnclaimedInput, ServiceUnclaimedIssued,
  ServiceLicenceRow, ServiceMintInput, ServiceMinted, ServiceMintedKey, ServiceRevocationList, ServiceVendor, ServiceVendorCreated, ServiceVendorInput,
  ServiceVendorKey, ServiceVendorStatus, ServiceVoucherMode, ServiceVoucherRow,
} from "./types/licensing-service.js";
export { isShelved, HISTORY_TARGET_GATEWAY, DEFAULT_TAG_HISTORY } from "./types/index.js";
export { ROLES, parseRole, hasRole } from "./core/roles.js";
export type { Role } from "./core/roles.js";
export { can, covers, isUnrestricted } from "./core/permissions.js";
export type { CapabilityAccess, Permissions } from "./core/permissions.js";
export type {
  BackupDestination, BackupDestinationInput, BackupDestinationKind, BackupDestinationResult, BackupFile, BackupFrequency, BackupRun, BackupScheduleInput,
  BackupScheduleSettings, BackupScheduleState, BackupStatus,
} from "./types/backup-schedule.js";
export type {
  AccessCheck, AccessCheckQuery, AccessEffective, Capability, EffectiveCapability, EffectiveState, ImpersonationEntry, Impersonator, CapabilityScopeKind, GatewayRole, GatewayRoleInput, RoleRef, Rule, RuleEffect, TagAccess, TagAccessRole, TagAccessRule, TagAccessRuleInput, TagAccessScopedRule, Tier, WhoAmI,
} from "./types/permissions.js";

// Value formatting (numeral-style patterns + engineering units)
export { BITS_FORMAT, formatTagValue, formatScalarValue } from "./format/tag-value.js";
export {
  COLOR_FORMAT, COLOR_MAP_PREFIX, COLOR_TOKENS, colorCss, colorToValue, isShowAsKeyword, matchColorRule, parseShowAs, ruleHolds, stringifyShowAs, valueAsColor,
} from "./format/show-as.js";
export type { ColorRule, ColorRuleOp, ColorToken, ShowAs, ShowAsKind } from "./format/show-as.js";
export type { FormatTagValueOptions } from "./format/tag-value.js";

// Tag paths and providers ([prov]A.B everywhere, types too, each in its own tree; [system]x for the gateway's own; [~]x the gateway's default)
export {
  DEFAULT_PROVIDER, SYSTEM_PROVIDER, SYSTEM_ROOT, GATEWAY_DEFAULT_REF, GATEWAY_DEFAULT_ROOT,
  isReservedProviderName, isValidProviderName, normalizeProviderName, splitTagPath, providerOfPath, localPath, qualifyPath,
  providerRootOf, isProviderRoot, isSystemPath, isGatewayTagPath, isDefaultRef, resolveDefaultRef,
  parentTagPath, leafName, childTagPath, parseTagInput, parseTypeInput, sameTypeRef,
} from "./core/tag-paths.js";
export type { TagInputOptions } from "./core/tag-paths.js";
export type { TagProvider, TagProviderInput, ProviderRewriteSummary } from "./types/index.js";

// UDT domain utilities (shared between gateway and dashboard)
export { parseInstanceParams, resolveRelativePath, substituteParams, normalizeParamKey, buildBuiltins } from "./core/index.js";
export type { SubstituteCtx } from "./core/index.js";
export { effectiveMembers, effectiveParameters, typeIsOrExtends, descendantTypePaths, memberSubstituteCtx, scriptParamValues,
  paramDataTypes, scriptParamKind, scriptParamValue } from "./core/udt-types.js";
export type { ScriptParamKind } from "./core/udt-types.js";

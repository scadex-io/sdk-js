/** Named queries: SQL kept on the gateway and run by name, with only the values for its parameters sent by the caller. */

import type { QueryColumnType } from "./dashboards.js";

export type NamedQueryKind = "query" | "update";

/** Who may run a query: anyone without signing in (`public`, limited per minute), or a role and above. */
export type NamedQueryAccess = "public" | "viewer" | "operator" | "engineer";

export type NamedQueryParameterType = "text" | "integer" | "number" | "boolean" | "time";

/** One `@name` of the SQL. A `time` is ISO 8601 text or milliseconds since 1970 (UTC when no zone is given). */
export interface NamedQueryParameter {
  name: string;
  type: NamedQueryParameterType;
  required: boolean;
  /** Text only: the longest value, 1 to 8,000 (255 unless set). */
  maxLength: number | null;
  /** Written as text whatever the type. Used when the caller sends nothing for the parameter. */
  defaultValue: string | null;
}

/** What the gateway has seen of a query since it started. Memory only: a restart begins again at zero. */
export interface NamedQueryActivity {
  runs: number;
  failures: number;
  lastAt: string | null;
  lastOk: boolean | null;
  lastError: string | null;
  lastMs: number | null;
  /** Runs in the last minute. */
  perMinute: number;
}

export interface NamedQuery {
  id: string;
  name: string;
  description: string;
  connectionId: string;
  /** The name of the database connection; null when it has been removed. */
  connectionName: string | null;
  kind: NamedQueryKind;
  sql: string;
  parameters: NamedQueryParameter[];
  access: NamedQueryAccess;
  enabled: boolean;
  /** Only a `query` returns rows: the most it returns, up to 20,000. */
  maxRows: number;
  /** Only for `public`: calls per minute from one address. */
  clientRatePerMinute: number;
  /** Only for `public`: calls per minute from everyone together. */
  totalRatePerMinute: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** Read only; leave it out of a write. */
  activity: NamedQueryActivity;
}

/** What a create or an update sends: the query without what the gateway keeps (id, who made it, when, its activity). */
export interface NamedQueryInput {
  name: string;
  description: string;
  connectionId: string;
  kind: NamedQueryKind;
  sql: string;
  parameters: NamedQueryParameter[];
  access: NamedQueryAccess;
  enabled: boolean;
  maxRows?: number;
  clientRatePerMinute?: number;
  totalRatePerMinute?: number;
}

/** A query as it stands in the editor, with the values to run it with. An update runs inside a transaction that is rolled back. */
export interface NamedQueryTestRequest {
  connectionId: string;
  kind: NamedQueryKind;
  sql: string;
  parameters: NamedQueryParameter[];
  maxRows?: number;
  params: Record<string, string | number | boolean | null>;
}

/** What a run of a `query` returned. `time` columns arrive as epoch milliseconds. */
export interface NamedQueryRows {
  kind: "query";
  columns: { name: string; type: QueryColumnType }[];
  rows: (number | string | boolean | null)[][];
  rowCount: number;
  truncated: boolean;
  elapsedMs: number;
}

/** What a run of an `update` did. From a test, `kept` is false: the change was rolled back. */
export interface NamedQueryChanged {
  kind: "update";
  rowsAffected: number;
  kept: boolean;
  elapsedMs: number;
}

export type NamedQueryResult = NamedQueryRows | NamedQueryChanged;

export type CallHomeState = "off" | "waiting" | "sent" | "failing";

/** Whether this gateway tells the one that collects check-ins that it is alive, and exactly what it says. Administrators only. */
export interface CallHomeStatus {
  enabled: boolean;
  state: CallHomeState;
  /** The gateway that collects the check-ins. */
  url: string;
  instanceId: string;
  instanceName: string | null;
  intervalMinutes: number;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  failures: number;
  nextAttemptAt: string | null;
  /** Check-ins that arrived since the gateway started. */
  sent: number;
  /** What the next check-in carries, by name. */
  payload: Record<string, string | number | boolean | null>;
}

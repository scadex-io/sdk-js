/** Dashboards: pages of panels, saved on the gateway and shown with live and recorded data. */

export interface DashboardSummary {
  id: string;
  name: string;
  description: string;
  /** Panels on the page, rows themselves not counted. */
  panelCount: number;
  /** Goes up by one with every save; a save can say which one it started from. */
  revision: number;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardRecord extends DashboardSummary {
  createdBy: string;
  /** The document: version, time, refresh, grid and panels. The dashboard app owns its shape. */
  definition: unknown;
}

export interface DashboardInput {
  name: string;
  description?: string;
  /** Omitted: an empty dashboard. */
  definition?: unknown;
}

export interface DashboardUpdate {
  name: string;
  description?: string;
  definition: unknown;
  /** The revision this change was made from; the save is refused with 409 if the dashboard has moved on. */
  baseRevision?: number;
}

export type QueryColumnType = "time" | "number" | "boolean" | "string";

/** What a SQL query returned. `time` columns arrive as epoch milliseconds. */
export interface SqlQueryResult {
  columns: { name: string; type: QueryColumnType }[];
  rows: (number | string | boolean | null)[][];
  rowCount: number;
  /** More rows matched than were returned. */
  truncated: boolean;
  elapsedMs: number;
}

export interface SqlPreviewRequest {
  connectionId: string;
  sql: string;
  /** Epoch milliseconds, bound to `@from` and `@to`. */
  from: number;
  to: number;
  intervalMs?: number;
  maxRows?: number;
}

export interface StoredQueryRequest {
  panelId: string;
  refId: string;
  from: number;
  to: number;
  intervalMs?: number;
  maxRows?: number;
}

/** A saved database connection, as far as a dashboard author needs to know it. */
export interface DashboardConnection {
  id: string;
  name: string;
  engine: string;
  engineLabel: string;
  /** connected, faulted, connecting or disabled. */
  state: string;
}

export interface DatabaseSchema {
  tables: { schema: string; name: string; columns: { name: string; type: string }[] }[];
  truncated: boolean;
}

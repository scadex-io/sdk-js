/**
 * What a module puts in the dashboard (its navigation and the script that draws its pages) and what the gateway keeps for it (documents and
 * assets), as the gateway's API says them. Added with contract 1.11 of the module API.
 */

import type { Role } from "../core/roles.js";

export type ModuleNavTone = "info" | "warning" | "intervention" | "alarm" | "running" | "inactive";

/** A count on a section's tile or an item's row, such as the tickets waiting. It states a number; what it means is the plant's to judge. */
export interface ModuleNavBadge {
  count: number;
  tone: ModuleNavTone;
  /** What the count is of, in words ("3 tickets waiting"). */
  label: string | null;
}

/** One entry of a section's panel: a page (`path`) or a fold of pages (`children`, one level deep). */
export interface ModuleNavItem {
  label: string;
  /** The page's path inside the module, starting with a slash. Null for a fold. */
  path: string | null;
  /** An icon name from the dashboard's set. Null when the module gave a file (`iconUrl`) or none. */
  icon: string | null;
  /** The address of the icon file, when the module shipped its own (an SVG or PNG in its ui folder). */
  iconUrl: string | null;
  /** A small heading above this entry, starting a group of the panel. */
  heading: string | null;
  startClosed: boolean;
  badge: ModuleNavBadge | null;
  children: ModuleNavItem[] | null;
}

/**
 * Which group of the rail a section's tile sits in: with what builds the plant (`build`), with what is looked at and used (`view`), with the
 * modules' own tiles (`modules`, the default), or at the foot with the gateway (`foot`).
 */
export type ModuleNavPlacement = "build" | "view" | "modules" | "foot";

/**
 * One section of the navigation. On its own it is a tile on the rail with a panel of its own; with `into` its items are added to an area the
 * dashboard has (`gateway`, `automation`, `data`, ...) instead, and when that area is not there it is a tile of its own after all.
 */
export interface ModuleNavSection {
  id: string;
  title: string;
  detail: string | null;
  icon: string | null;
  iconUrl: string | null;
  placement: ModuleNavPlacement;
  into: string | null;
  /** The path the tile opens when nothing in the section was visited yet. */
  landing: string | null;
  badge: ModuleNavBadge | null;
  items: ModuleNavItem[];
}

/** A running module that has pages, as the dashboard is told of it: only the sections the signed-in role may see. */
export interface ModuleUi {
  id: string;
  name: string;
  version: string;
  /** Where the script that draws the module's pages is loaded from; changes with the module's files. Null when it has no pages. */
  entry: string | null;
  styles: string[];
  sections: ModuleNavSection[];
}

export interface ModuleUiList {
  modules: ModuleUi[];
}

// ---- documents ----

/** One document of a collection: a JSON object a module keeps, found by its id. */
export interface ModuleDocument<T = Record<string, unknown>> {
  collection: string;
  id: string;
  value: T;
  /** Counts the writes to this document, from 1. Send it back as `ifVersion` to refuse a write that would overwrite someone else's. */
  version: number;
  createdAt: string;
  updatedAt: string;
  /** The person (or key) behind the last write that came through the API; null for a write the module made itself. */
  updatedBy: string | null;
}

export type ModuleDocumentOp = "eq" | "ne" | "lt" | "lte" | "gt" | "gte" | "prefix" | "contains" | "in" | "exists";

/**
 * A condition on one field, written with dots for the levels inside it (`address.country`). `$id`, `$createdAt`, `$updatedAt` and `$version` are
 * the document's own. `in` takes an array; `exists` takes a boolean; `prefix` and `contains` take text and ignore case.
 */
export interface ModuleDocumentFilter {
  field: string;
  op: ModuleDocumentOp;
  value?: unknown;
}

/** What to read from a collection: every filter must hold; ordered by a field (the id when there is none); a page at a time (500 at most). */
export interface ModuleDocumentQuery {
  where?: ModuleDocumentFilter[];
  orderBy?: string;
  desc?: boolean;
  limit?: number;
  skip?: number;
}

export interface ModuleDocumentPage<T = Record<string, unknown>> {
  items: ModuleDocument<T>[];
  total: number;
  skip: number;
  limit: number;
}

export interface ModuleCollectionInfo {
  name: string;
  documents: number;
  bytes: number;
  updatedAt: string | null;
}

export interface ModuleCollections {
  collections: ModuleCollectionInfo[];
  documents: number;
  bytes: number;
}

// ---- assets ----

/** What the gateway knows of an asset without reading it. */
export interface ModuleAsset {
  /** Where it sits in the module's assets: segments split by slashes, like a file's path. */
  path: string;
  contentType: string;
  size: number;
  /** The hash of the content in lowercase hex, which is also its ETag. */
  sha256: string;
  createdAt: string;
  updatedAt: string;
  /** Small notes the module (or a person through the API) attached. */
  metadata: Record<string, string>;
  updatedBy: string | null;
}

export interface ModuleAssetList {
  assets: ModuleAsset[];
  /** How many assets, and how many bytes, the module keeps in all (not only those listed). */
  count: number;
  bytes: number;
  maxAssetBytes: number;
  maxBytes: number;
}

// ---- what a page is given ----

/** The signed-in person a module's page is drawn for. */
export interface ModuleUiUser {
  id: string | null;
  name: string | null;
  email: string | null;
  role: Role;
}

/** Where the page is inside the module: the path (starting with a slash, the module's own) and the query string (with its `?`, or empty). */
export interface ModuleLocation {
  path: string;
  search: string;
}

/**
 * A module's own routes (`/api/v1/modules/{id}/...`), called as the signed-in person: JSON in, JSON out. A failed call throws a `ScadexApiError`
 * that keeps the body the module sent, so a module that answers `{"error": {"code", "message", "fields"}}` can be read.
 */
export interface ModuleApi {
  get<T = unknown>(path: string): Promise<T>;
  post<T = unknown>(path: string, body?: unknown): Promise<T>;
  put<T = unknown>(path: string, body?: unknown): Promise<T>;
  patch<T = unknown>(path: string, body?: unknown): Promise<T>;
  delete<T = unknown>(path: string): Promise<T>;
  /** The address of one of the module's routes, for a link or an image. */
  url(path: string): string;
}

/** The documents the gateway keeps for a module, through the gateway's API. */
export interface ModuleDocumentsClient {
  collections(): Promise<ModuleCollections>;
  query<T = Record<string, unknown>>(collection: string, query?: ModuleDocumentQuery): Promise<ModuleDocumentPage<T>>;
  get<T = Record<string, unknown>>(collection: string, id: string): Promise<ModuleDocument<T> | null>;
  /** Adds a document under an id the gateway makes up. */
  create<T = Record<string, unknown>>(collection: string, value: T): Promise<ModuleDocument<T>>;
  /** Writes the whole document. With `ifVersion` (0: it must not exist yet) a write based on an old version is refused with a 409 that says where the document is. */
  put<T = Record<string, unknown>>(collection: string, id: string, value: T, opts?: { ifVersion?: number }): Promise<ModuleDocument<T>>;
  /** Changes the fields the patch names and leaves the others (a JSON merge patch: null removes a field). */
  patch<T = Record<string, unknown>>(collection: string, id: string, patch: Partial<Record<keyof T, unknown>> | Record<string, unknown>, opts?: { ifVersion?: number }): Promise<ModuleDocument<T>>;
  delete(collection: string, id: string, opts?: { ifVersion?: number }): Promise<void>;
  /** Deletes every document of a collection. The number removed. */
  drop(collection: string): Promise<number>;
}

/** The files the gateway keeps for a module, through the gateway's API. */
export interface ModuleAssetsClient {
  list(prefix?: string): Promise<ModuleAssetList>;
  /** Stores a file under a path, replacing what was there. */
  put(path: string, content: Blob | ArrayBuffer | Uint8Array | string, opts?: { contentType?: string; metadata?: Record<string, string> }): Promise<ModuleAsset>;
  /** Stores a file a person chose, under its own name or the path given. */
  upload(file: File, opts?: { path?: string; metadata?: Record<string, string> }): Promise<ModuleAsset>;
  delete(path: string): Promise<void>;
  /** The address of an asset, for an image or a link. Pictures, plain text, CSV and JSON show in a page; anything else is offered as a download. */
  url(path: string, opts?: { download?: boolean }): string;
  /** The content, read as a blob. Null when there is no such asset. */
  read(path: string): Promise<Blob | null>;
}

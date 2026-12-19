/**
 * What a module's pages are written against. A module ships a script (`ui/index.js` in its folder) and declares the navigation that leads to it
 * in `module.json`; the dashboard loads the script when someone opens one of the module's pages, and hands it an element to draw in and a
 * {@link ModuleUiContext}. The script is a classic script that registers itself:
 *
 * ```ts
 * import { registerModuleUi } from "@scadex.io/sdk/module-ui";
 * registerModuleUi("io.acme.crm", { mount(container, context) { ...; return () => cleanup(); } });
 * ```
 *
 * The same script runs on every gateway the module is installed on, so it takes everything it needs from the context and from the host's kit
 * (React, the UI kit, the SDK client) and bundles the rest. Build it with the preset in `@scadex.io/sdk/module-ui/vite`.
 */

import type { ComponentType } from "react";
import type { ScadexClient } from "../client/scadex-client.js";
import type { ModuleApi, ModuleAssetsClient, ModuleDocumentsClient, ModuleLocation, ModuleUiUser } from "../types/module-ui.js";

export type {
  ModuleApi, ModuleAssetsClient, ModuleDocumentsClient, ModuleLocation, ModuleUiUser,
} from "../types/module-ui.js";

/** The global the dashboard puts the registration function on, before it loads any module's script. */
export const MODULE_UI_GLOBAL = "scadexModule";

/** The global the dashboard puts what a module's script shares with it on (React, the UI kit, the client), so the script need not bundle them. */
export const MODULE_HOST_GLOBAL = "__scadexHost";

/**
 * The packages a module's script takes from the dashboard instead of bundling, and where on {@link MODULE_HOST_GLOBAL} each is. Two copies of
 * React in one page would break hooks, and a second copy of the UI kit would not follow the dashboard's themes.
 */
export const MODULE_HOST_EXTERNALS = {
  react: "react",
  "react/jsx-runtime": "jsxRuntime",
  "react-dom": "reactDom",
  "react-dom/client": "reactDomClient",
  "@tanstack/react-query": "reactQuery",
  "@scadex.io/ui": "ui",
  "@scadex.io/module-kit": "kit",
  "@scadex.io/sdk": "sdk",
  "@scadex.io/sdk/react": "sdkReact",
} as const;

export type ModuleHostExternal = keyof typeof MODULE_HOST_EXTERNALS;

export interface ModuleNavigateOptions {
  /** Replace the current entry of the browser's history instead of adding one. */
  replace?: boolean;
}

/** What the dashboard gives a module's script for one visit to its pages. */
export interface ModuleUiContext {
  readonly moduleId: string;
  readonly version: string;
  /** The signed-in person. A page shows what their role may use; the gateway still refuses what it must. */
  readonly user: ModuleUiUser;
  /** The gateway's client, as the signed-in person: tags, alarms, the other modules. */
  readonly client: ScadexClient;
  /** This module's own routes. */
  readonly api: ModuleApi;
  /** The documents the gateway keeps for this module. */
  readonly documents: ModuleDocumentsClient;
  /** The files the gateway keeps for this module. */
  readonly assets: ModuleAssetsClient;
  /** The dashboard's query cache (`@tanstack/react-query`'s `QueryClient`), so a page's queries live with the rest of the dashboard's. */
  readonly queryClient: unknown;
  /** Where the page is now. */
  location(): ModuleLocation;
  /** Goes to a page of this module (`/accounts`, `/accounts/42?tab=orders`). */
  navigate(to: string, options?: ModuleNavigateOptions): void;
  /** The address a link to a page of this module needs, so that opening it in a new tab works. */
  href(to: string): string;
  /** Called when the page changes inside the module, and when only its query string does. Returns what stops listening. */
  onLocationChange(listener: (location: ModuleLocation) => void): () => void;
  /** The address of a file in the module's `ui` folder (an image, a font). */
  assetUrl(file: string): string;
  /** Whether the dashboard is dark or light now. Colours come from the dashboard's own variables and follow it without a call. */
  mode(): "light" | "dark";
}

/**
 * What a module's script gives the dashboard: pages drawn as a React component inside the dashboard's own tree (`component`, which is what
 * {@link reactEntry} makes), or drawn by the module itself in an element it is given (`mount`). A React module takes the first: it shares the
 * dashboard's providers (the query cache, the client, the router), so its hooks and the kit's work as they do in the dashboard's own pages.
 */
export interface ModuleUiEntry {
  /**
   * Draws the module's pages in `container` and returns what removes them. The dashboard calls it once when someone goes into the module's pages
   * (not again when they move between them: `context.onLocationChange` tells it where they went) and calls what it returned when they leave.
   * Not used when there is a `component`.
   */
  mount?(container: HTMLElement, context: ModuleUiContext): void | (() => void) | Promise<void | (() => void)>;
  /** A React component for the module's pages, drawn once for the visit with the context; it follows the page with `useModuleLocation`. */
  component?: ComponentType<{ context: ModuleUiContext }>;
}

/** What the dashboard puts at `globalThis.scadexModule`. */
export interface ModuleUiRegistry {
  register(moduleId: string, entry: ModuleUiEntry): void;
}

/**
 * Registers a module's pages with the dashboard. Call it once, as the script loads. The id must be the module's own: the dashboard refuses a
 * script that registers as another module.
 */
export function registerModuleUi(moduleId: string, entry: ModuleUiEntry): void {
  const registry = (globalThis as unknown as Record<string, ModuleUiRegistry | undefined>)[MODULE_UI_GLOBAL];
  if (!registry || typeof registry.register !== "function") {
    throw new Error("This script has to be loaded by the SCADEx dashboard: there is no scadexModule registry to register with.");
  }
  registry.register(moduleId, entry);
}

// ---- paths ----

const FAKE_ORIGIN = "http://module.invalid";

/** Splits `/accounts/42?tab=orders#top` into the path and the query string (with its `?`). The fragment is dropped. */
export function parseModuleTarget(to: string): ModuleLocation {
  const url = new URL(to.startsWith("/") ? to : `/${to}`, FAKE_ORIGIN);
  const path = url.pathname.length > 1 && url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
  return { path, search: url.search };
}

/** `/accounts` and `?tab=orders` as one target, as `navigate` takes it. */
export function moduleTarget(location: ModuleLocation): string {
  return `${location.path}${location.search}`;
}

/** Whether `path` is `section` or a page under it (`/accounts/42` is under `/accounts`; `/accountsx` is not). */
export function underModulePath(path: string, section: string): boolean {
  return section === "/" ? path === "/" : path === section || path.startsWith(`${section}/`);
}

/** The segments of a path (`/accounts/42` is `["accounts", "42"]`), decoded. */
export function moduleSegments(path: string): string[] {
  return path.split("/").filter(Boolean).map(part => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });
}

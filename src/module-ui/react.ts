/**
 * React helpers for a module's pages: the context a page was given, where it is, links that stay inside the dashboard, and the entry that
 * mounts a React tree. `react` and `react-dom/client` are the dashboard's own when the script is built with the preset in `./vite`.
 */

import {
  createContext, createElement, useCallback, useContext, useMemo, useSyncExternalStore,
  type AnchorHTMLAttributes, type ComponentType, type MouseEvent, type ReactElement, type ReactNode,
} from "react";
import { createRoot } from "react-dom/client";
import { moduleTarget, parseModuleTarget, type ModuleNavigateOptions, type ModuleUiContext, type ModuleUiEntry } from "./index.js";
import type { ModuleLocation } from "../types/module-ui.js";

const Context = createContext<ModuleUiContext | null>(null);

/** Makes the context available to the pages below it. {@link reactEntry} does this for the whole tree. */
export function ModuleUiProvider({ context, children }: { context: ModuleUiContext; children?: ReactNode }): ReactElement {
  return createElement(Context.Provider, { value: context }, children);
}

/** The context the dashboard gave the module's script. Throws outside a tree mounted by {@link reactEntry} (or a {@link ModuleUiProvider}). */
export function useModuleUi(): ModuleUiContext {
  const context = useContext(Context);
  if (!context) throw new Error("useModuleUi has to be used inside the module's pages: mount them with reactEntry.");
  return context;
}

/** Where the page is inside the module. The page redraws when it moves, and when only its query string does. */
export function useModuleLocation(): ModuleLocation {
  const context = useModuleUi();
  const key = useSyncExternalStore(
    useCallback((onChange: () => void) => context.onLocationChange(onChange), [context]),
    () => moduleTarget(context.location()),
    () => moduleTarget(context.location()),
  );
  return useMemo(() => parseModuleTarget(key), [key]);
}

/** Goes to a page of the module. */
export function useModuleNavigate(): (to: string, options?: ModuleNavigateOptions) => void {
  const context = useModuleUi();
  return useCallback((to, options) => context.navigate(to, options), [context]);
}

/**
 * The query string as a value to read and a function to change. A change keeps the page and replaces the entry of the history, so Back goes to
 * the page before and not through every filter someone tried. A key set to `undefined` or an empty string is removed.
 */
export function useModuleSearchParams(): [URLSearchParams, (changes: Record<string, string | undefined>, options?: ModuleNavigateOptions) => void] {
  const context = useModuleUi();
  const { path, search } = useModuleLocation();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const change = useCallback((changes: Record<string, string | undefined>, options: ModuleNavigateOptions = { replace: true }) => {
    const next = new URLSearchParams(context.location().search);
    for (const [key, value] of Object.entries(changes)) {
      if (value === undefined || value === "") next.delete(key);
      else next.set(key, value);
    }
    const query = next.toString();
    context.navigate(`${path}${query ? `?${query}` : ""}`, options);
  }, [context, path]);
  return [params, change];
}

/** A link to a page of the module: it opens in a new tab like any link, and goes there without reloading when it is simply clicked. */
export function ModuleLink({ to, replace, onClick, children, ...rest }: { to: string; replace?: boolean } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">): ReactElement {
  const context = useModuleUi();
  const handle = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || rest.target === "_blank") return;
    event.preventDefault();
    context.navigate(to, { replace });
  };
  return createElement("a", { ...rest, href: context.href(to), onClick: handle }, children);
}

export interface ReactEntryOptions {
  /** Wraps the pages, for what every page needs (an error boundary, a provider of the module's own). */
  wrap?: (tree: ReactElement, context: ModuleUiContext) => ReactElement;
}

/**
 * An entry that draws `App` in React. The dashboard draws it inside its own tree, so the dashboard's providers (the query cache among them) are
 * there for the module's hooks. When something else loads the script and only calls `mount`, `App` gets a root of its own instead.
 */
export function reactEntry(App: ComponentType, options: ReactEntryOptions = {}): ModuleUiEntry {
  const tree = (context: ModuleUiContext): ReactElement => {
    const page = createElement(ModuleUiProvider, { context }, createElement(App));
    return options.wrap ? options.wrap(page, context) : page;
  };
  return {
    component: ({ context }) => tree(context),
    mount(container, context) {
      const root = createRoot(container);
      root.render(tree(context));
      return () => root.unmount();
    },
  };
}

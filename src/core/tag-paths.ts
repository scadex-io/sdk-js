/**
 * Tag paths and the providers that hold them, as the gateway reads them (Scadex.Sdk/Tags/TagPaths.cs is the same rules).
 *
 * Every path names its provider in brackets in front: `[default]Plant.Tank1.Level`, `[Line_B]Plant.Tank1.Level`. The
 * gateway's own tags are the provider `system` (always written in lower case): `[system]time`, `[system]performance.cpu`.
 * A provider's top is its key alone (`[default]`, `[system]`); its top-level tags name it as their parent.
 *
 * Each provider holds two trees: its tags and its types. A type's path is written like a tag's, `[P]Csw.Motor`
 * (`[system]dtl` for the ones that come with Scadex), and a type and a tag may share a path: what tells them apart is the
 * tree a row is in (`Tag.tree`) or where the path is used (a type reference, an instance's type, `extends`: the types tree;
 * anything else: the tags tree). Nothing in a path says which tree it is in.
 *
 * `[~]X` names the gateway's default provider, whichever that is when the path is used: a reference written so follows the
 * default when it is switched. `[default]X` is the provider literally named `default`. A path written without a provider
 * means the gateway's default provider for a tag (a setting, so the caller passes its name), and the referring provider's own
 * type for a type.
 */

/** The name the provider with id `default` has at first. It can be renamed: read the gateway's default from its list. */
export const DEFAULT_PROVIDER = "default";
/** The gateway's own provider. Accepted in any case on input, always written `system`. */
export const SYSTEM_PROVIDER = "system";
/** The top of the gateway's own tags. */
export const SYSTEM_ROOT = `[${SYSTEM_PROVIDER}]`;
/** What stands for the gateway's default provider in a path, `[~]X`: whichever provider the setting names when it is used. */
export const GATEWAY_DEFAULT_REF = "~";
/** The top of the gateway's default provider as a reference: `[~]`. */
export const GATEWAY_DEFAULT_ROOT = `[${GATEWAY_DEFAULT_REF}]`;

const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** A name no provider made here may take: `system` (any case) and `types`. */
export const isReservedProviderName = (name: string): boolean => name.toLowerCase() === SYSTEM_PROVIDER || name === "types";

/** Letters, digits, `_` and `-`; case matters. */
export const isValidProviderName = (name: string | null | undefined): boolean => !!name && NAME_RE.test(name);

/** A provider's name as paths carry it: `System`/`SYSTEM` → `system`, every other name as given (case matters). */
export const normalizeProviderName = (name: string): string => (name.toLowerCase() === SYSTEM_PROVIDER ? SYSTEM_PROVIDER : name);

/**
 * `[P]A.B` → `{ provider: "P", local: "A.B" }`; `A.B` → `{ provider: null, local: "A.B" }`. `[System]x` reads as `system`,
 * `[~]x` as the provider `~` (the gateway's default, see `resolveDefaultRef`).
 */
export function splitTagPath(path: string): { provider: string | null; local: string } {
  if (path.length > 2 && path[0] === "[") {
    const close = path.indexOf("]", 1);
    if (close > 1) {
      const name = path.slice(1, close);
      if (name === GATEWAY_DEFAULT_REF || NAME_RE.test(name)) return { provider: normalizeProviderName(name), local: path.slice(close + 1) };
    }
  }
  return { provider: null, local: path };
}

/** The provider a path names (`~` for `[~]x`), or null for one written without (unqualified input). */
export const providerOfPath = (path: string): string | null => splitTagPath(path).provider;

export const localPath = (path: string): string => splitTagPath(path).local;

/** A path inside a provider: `[P]local`. */
export const qualifyPath = (provider: string, local: string): string => `[${normalizeProviderName(provider)}]${local}`;

/** A provider's top, which its top-level tags name as their parent: `[P]`. */
export const providerRootOf = (provider: string): string => `[${normalizeProviderName(provider)}]`;

export function isProviderRoot(path: string | null | undefined): boolean {
  if (!path) return false;
  const { provider, local } = splitTagPath(path);
  return provider !== null && local === "";
}

/** In the gateway's own provider (its tags, or in a type context its types). */
export const isSystemPath = (path: string | null | undefined): boolean => !!path && providerOfPath(path) === SYSTEM_PROVIDER;

/**
 * One of the gateway's own tags (`[system]x`), or its top. The caller holds a path of the tags tree: a type of System's
 * (`[system]dtl`) is told apart by its tree, not by its path.
 */
export const isGatewayTagPath = (path: string | null | undefined): boolean => isSystemPath(path);

/** Written for the gateway's default provider, whichever it is when used: `[~]x`, or `[~]` itself. */
export const isDefaultRef = (path: string | null | undefined): boolean => !!path && providerOfPath(path) === GATEWAY_DEFAULT_REF;

/**
 * A path as it reads now, to show or go to: `[~]X` in the provider the gateway's default is (`defaultProvider`, by name).
 * Anything else is returned as given.
 */
export function resolveDefaultRef(path: string, defaultProvider: string): string {
  const { provider, local } = splitTagPath(path);
  return provider === GATEWAY_DEFAULT_REF ? qualifyPath(defaultProvider, local) : path;
}

/** `[P]A.B` → `[P]A`; `[P]A` → `[P]` (the provider's top, not none); `A` → null; `[P]` → null. */
export function parentTagPath(path: string): string | null {
  const { provider, local } = splitTagPath(path);
  if (local === "") return null;
  const dot = local.lastIndexOf(".");
  if (provider === null) return dot >= 0 ? local.slice(0, dot) : null;
  return dot >= 0 ? qualifyPath(provider, local.slice(0, dot)) : providerRootOf(provider);
}

/** A tag's own name. A provider's top is named after the provider. */
export function leafName(path: string): string {
  const { provider, local } = splitTagPath(path);
  if (local === "") return provider ?? "";
  return local.slice(local.lastIndexOf(".") + 1);
}

/** The path of `name` in `parent` (`[P]`: P's top). Without a parent the name alone, which the gateway reads in its default. */
export function childTagPath(parent: string | null | undefined, name: string): string {
  if (!parent) return name;
  return isProviderRoot(parent) ? parent + name : `${parent}.${name}`;
}

// ── Reading what is typed ───────────────────────────────────────────────────

export interface TagInputOptions {
  /**
   * The text is a reference (a binding, a derived tag's source, an expression's `tag('…')`, an event stream's or a report's
   * tags, a watchlist): a path typed without a provider is written `[~]X`, and `[~]X` is kept, so it follows the gateway's
   * default when that is switched. Otherwise (a place to go to or to put a tag) both read in the default as it is now.
   */
  reference?: boolean;
}

/**
 * A tag path as typed, in its stored form: a provider written in any case for `system`, and one written without a provider
 * in the gateway's default (`defaultProvider`, by name), or as `[~]X` for a reference. Relative references (`./X`, `../X`)
 * and empty text are returned as given.
 */
export function parseTagInput(text: string, defaultProvider: string, opts: TagInputOptions = {}): string {
  const t = text.trim();
  if (!t || t.startsWith(".")) return t;
  const { provider, local } = splitTagPath(t);
  if (provider === null) return qualifyPath(opts.reference ? GATEWAY_DEFAULT_REF : defaultProvider, t);
  if (provider === GATEWAY_DEFAULT_REF) return qualifyPath(opts.reference ? GATEWAY_DEFAULT_REF : defaultProvider, local);
  return qualifyPath(provider, local);
}

/**
 * A type as typed in a type context, in its stored form: `Motor` → `[owner]Motor`; `[P]Motor` → `[P]Motor`; `[~]Motor` → the
 * gateway default's (`[<defaultProvider>]Motor` when its name is given, else as typed, for the gateway to name it when it is
 * saved). Empty text is returned as given.
 */
export function parseTypeInput(text: string, ownerProvider: string, defaultProvider?: string): string {
  const t = text.trim();
  if (!t) return t;
  const { provider, local } = splitTagPath(t);
  if (provider === GATEWAY_DEFAULT_REF) return defaultProvider ? qualifyPath(defaultProvider, local) : t;
  return qualifyPath(provider ?? ownerProvider, local);
}

/** Whether two type references name the same type, either written with their provider or without (the owner's own). */
export function sameTypeRef(a: string | null | undefined, b: string | null | undefined, ownerProvider: string): boolean {
  if (!a || !b) return false;
  return parseTypeInput(a, ownerProvider) === parseTypeInput(b, ownerProvider);
}

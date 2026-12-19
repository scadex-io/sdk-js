import { leafName, parentTagPath, parseTagInput, qualifyPath, splitTagPath } from './tag-paths.js';
/**
 * UDT (User-Defined Type) domain utilities shared between gateway and dashboard.
 *
 * These functions define the canonical behaviour for UDT parameter handling,
 * template substitution, and relative path resolution. Both the gateway
 * (materialisation pass) and the dashboard (live preview) import from here so
 * the logic is guaranteed to be identical.
 */

// ─── Parameter key normalisation ─────────────────────────────────────────────

/** Strip leading/trailing braces from a key: `"{OPCUA}"` → `"OPCUA"`. */
export const normalizeParamKey = (k: string) => k.replace(/^\{+|\}+$/g, '').trim();

// ─── parseInstanceParams ──────────────────────────────────────────────────────

/**
 * Parse the `parameters` field stored on a UDT instance into a plain
 * `Record<string, string>`. The gateway hands it back as JSON text in some
 * responses and as an already-parsed object in others, so both are accepted —
 * treating the object form as malformed silently swapped an instance's values
 * for the type's defaults in the editor.
 *
 * Older instances were saved with brace-wrapped keys (`{"{OPCUA}":"PLC1"}`).
 * Both forms may coexist in the same object; this function normalises them and
 * prefers the non-empty value when both forms are present for the same key.
 */
export const parseInstanceParams = (
  raw: string | Record<string, unknown> | null | undefined,
): Record<string, string> => {
  if (!raw) return {};
  try {
    const parsed: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        const key = normalizeParamKey(k);
        const value = String(v ?? '');
        const existing = out[key];
        if (existing !== undefined && existing !== '' && value === '') continue;
        out[key] = value;
      }
      return out;
    }
  } catch {
    /* malformed JSON — return empty */
  }
  return {};
};

// ─── resolveRelativePath ──────────────────────────────────────────────────────

/**
 * Resolve a possibly-relative tag path against an instance's root path.
 *
 * Mirrors Ignition-style relative tag references:
 *   - `"."          → instanceRoot`
 *   - `"./Speed"    → "Plant1.LineA.Motor1.Speed"`
 *   - `".."         → "Plant1.LineA"`
 *   - `"[default]Plant1.X.Y" → unchanged` (absolute path; `[System]` is written `[system]`)
 *   - `"Plant1.X.Y"` → in `defaultProvider` when one is given (the gateway's default provider), else unchanged
 *
 * A relative path stays inside the instance's provider: `..` never climbs above the provider's top.
 */
export const resolveRelativePath = (
  rel: string | null | undefined,
  instanceRoot: string,
  defaultProvider?: string | null,
): string | null => {
  if (rel === null || rel === undefined) return rel ?? null;
  if (!rel.startsWith('.')) {
    const { provider, local } = splitTagPath(rel);
    if (provider !== null) return qualifyPath(provider, local);
    return defaultProvider ? parseTagInput(rel, defaultProvider) : rel;
  }

  // A relative path stays in the provider it starts from: ".." stops at the provider's top.
  const { provider, local } = splitTagPath(instanceRoot);
  const parts = rel.split('/');
  let base: string[] = local ? local.split('.') : [];
  let consumed = 0;
  for (const p of parts) {
    if (p === '.') {
      consumed++;
    } else if (p === '..') {
      if (base.length === 0) return rel; // cannot ascend past root
      base = base.slice(0, -1);
      consumed++;
    } else {
      break;
    }
  }
  const remainder = parts.slice(consumed).join('/');
  const inProvider = (inner: string) => (provider === null ? inner : qualifyPath(provider, inner));
  if (!remainder) return inProvider(base.join('.'));
  return inProvider([...base, ...remainder.split('.')].filter(Boolean).join('.'));
};

// ─── buildBuiltins ────────────────────────────────────────────────────────────

/**
 * Build the built-in substitution variables for a UDT member.
 *
 * Canonical derivation shared by the gateway materialiser and the dashboard
 * live previews so `{InstanceName}`, `{TagName}`, etc. resolve identically:
 *   - `InstanceName`   → leaf segment of `instancePath`
 *   - `InstancePath`   → the instance root path
 *   - `InstanceParent` → everything above the instance
 *   - `TagName`        → leaf segment of `memberKey`
 *   - `TagPath`        → the member key
 *   - `RootMember`     → the type's root member key (shorthand for `../..`)
 */
export const buildBuiltins = (
  instancePath: string,
  memberKey?: string,
  rootMemberKey?: string | null,
): Record<string, string> => {
  const memberParts = memberKey ? memberKey.split('.') : [];
  return {
    InstanceName:   leafName(instancePath),
    InstancePath:   instancePath,
    InstanceParent: parentTagPath(instancePath) ?? '',
    TagName:        memberParts[memberParts.length - 1] ?? '',
    TagPath:        memberKey ?? '',
    RootMember:     rootMemberKey ?? '',
  };
};

// ─── substituteParams ─────────────────────────────────────────────────────────

/** Context object passed to {@link substituteParams}. */
export type SubstituteCtx = {
  /** Resolved parameter values for this instance (`OPCUA → "PLC1"`). */
  params: Record<string, string>;
  /** Default values declared on the UDT type (fallback when instance has no override). */
  paramDefaults: Record<string, string>;
  /** Built-in runtime variables (`InstanceName`, `TagName`, etc.). */
  builtins: Record<string, string>;
};

const PARAM_RE = /\{([A-Za-z_]\w*)((?:\|[A-Za-z]+)*)\}/g;

const splitWords = (s: string): string[] =>
  s
    .split(/[^A-Za-z0-9]+/)
    .flatMap((seg) => seg.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/\s+/))
    .filter(Boolean);

const capWord = (w: string) => (w ? (w[0] as string).toUpperCase() + w.slice(1).toLowerCase() : w);

const MODIFIERS: Record<string, (v: string) => string> = {
  upper:      (v) => v.toUpperCase(),
  lower:      (v) => v.toLowerCase(),
  trim:       (v) => v.trim(),
  capitalize: (v) => (v ? (v[0] as string).toUpperCase() + v.slice(1).toLowerCase() : v),
  title:      (v) => v.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()),
  snake:      (v) => splitWords(v).join('_').toLowerCase(),
  kebab:      (v) => splitWords(v).join('-').toLowerCase(),
  pascal:     (v) => splitWords(v).map(capWord).join(''),
  camel:      (v) => splitWords(v).map((w, i) => (i === 0 ? w.toLowerCase() : capWord(w))).join(''),
};

/**
 * Substitute `{PARAM|modifier}` placeholders in a template string.
 *
 * Lookup order: `params` → `builtins` → `paramDefaults`.
 * Unresolved placeholders are left as-is so they stay visible.
 * Multiple modifiers are chainable: `{Name|trim|upper}`.
 */
export const substituteParams = (
  s: string | null | undefined,
  ctx: SubstituteCtx,
): string | null => {
  if (s === null || s === undefined) return s ?? null;
  return s.replace(PARAM_RE, (whole, key, modPart: string) => {
    let value: string | undefined;
    if (key in ctx.params) value = ctx.params[key];
    else if (key in ctx.builtins) value = ctx.builtins[key];
    else if (key in ctx.paramDefaults) value = ctx.paramDefaults[key];
    else return whole; // leave placeholder intact
    if (value === undefined) return whole;

    if (!modPart) return value;
    for (const name of modPart.slice(1).split('|')) {
      const fn = MODIFIERS[name.toLowerCase()];
      if (!fn) return whole; // unknown modifier → leave entire placeholder
      value = fn(value);
    }
    return value;
  });
};

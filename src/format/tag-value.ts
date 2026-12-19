import { format as formatNumber } from "numerable";
import type { Tag } from "../types/index.js";
import type { TagValueMessage } from "../client/websocket.js";

export interface FormatTagValueOptions {
  /** Apply `tag.numeric.formatString` to numeric values via numerable.
   *  Set to false to bypass and use the default number formatter. */
  format?: boolean;
  /** Append the engineering unit. Looks at `msg.unit` first, then
   *  `tag.numeric.engUnit`. Set to false to suppress entirely. */
  unit?: boolean;
  /** Shown when value is null/undefined or message is missing. */
  fallback?: string;
  /** Use `msg.formattedValue` from the gateway when present. The gateway
   *  doesn't currently set this, but it's the contract for server-side
   *  formatting and we honour it by default. */
  preferServer?: boolean;
}

const DEFAULTS = { format: true, unit: true, fallback: "—", preferServer: true } as const;

import { BITS_FORMAT, COLOR_FORMAT, COLOR_MAP_PREFIX, matchColorRule, parseShowAs, valueAsColor } from "./show-as.js";
export { BITS_FORMAT };

/** Cheap, locale-aware fallback when no pattern is set. Mirrors what most SCADA
 *  tools display: thousand separators when ≥1000, two decimals otherwise. */
function defaultNumber(v: number): string {
  if (Math.abs(v) >= 1000) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (Math.abs(v) >= 1) return v.toFixed(2);
  if (v === 0) return "0";
  return v.toFixed(4);
}

/**
 * Pure value→string formatter shared by the client (`formatTagValue`) and the
 * gateway (which stamps `formattedValue` into each message). Value-shape aware:
 * booleans → TRUE/FALSE, numbers use the numeral-style `formatString` (falling
 * back to a locale-aware default), objects collapse to `{…}`/`[…]`, everything
 * else is coerced to string. The `unit` is appended to scalar renderings.
 */
export function formatScalarValue(
  value: unknown,
  opts: { formatString?: string | null; unit?: string | null } = {},
): string {
  const unit = opts.unit || undefined;
  const withUnit = (s: string) => (unit ? `${s} ${unit}` : s);

  if (value === null || value === undefined) return "";

  const keyword = opts.formatString?.trim();
  // A colour shows as its code; a colour by value as the value (or only its rule's word, when asked).
  if (keyword === COLOR_FORMAT) return valueAsColor(value)?.toUpperCase() ?? (typeof value === "object" ? previewObject(value) : String(value));
  if (keyword?.startsWith(COLOR_MAP_PREFIX)) {
    const showAs = parseShowAs(keyword);
    if (showAs.kind === "colorMap") {
      const rule = matchColorRule(showAs.rules, value);
      if (showAs.labelOnly && rule?.label) return rule.label;
      return formatScalarValue(value, { formatString: showAs.pattern ?? "", unit: opts.unit });
    }
  }

  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";

  if (typeof value === "number") {
    const pattern = opts.formatString || undefined;
    if (pattern?.trim() === BITS_FORMAT) return withUnit(String(value));
    if (pattern && pattern.trim()) {
      try {
        return withUnit(formatNumber(value, pattern));
      } catch {
        /* invalid pattern — fall through to default */
      }
    }
    return withUnit(defaultNumber(value));
  }

  if (typeof value === "object") return previewObject(value);
  return withUnit(String(value));
}

const PREVIEW_MEMBERS = 4;
const PREVIEW_CHARS = 80;

function previewMember(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "string") return value.length > 20 ? `${value.slice(0, 19)}…` : value;
  if (Array.isArray(value)) return `[${value.length}]`;
  if (typeof value === "object") return "{…}";
  return String(value);
}

/**
 * A short look inside a structured value, such as `{Name: Pump, Speed: 42, …}`, so a structure
 * isn't just a pair of braces. The full value is shown wherever there is room for it.
 */
function previewObject(value: object): string {
  if (Array.isArray(value)) return "[…]";
  const entries = Object.entries(value);
  if (entries.length === 0) return "{}";
  const shown = entries.slice(0, PREVIEW_MEMBERS).map(([key, member]) => `${key}: ${previewMember(member)}`);
  const text = `{${shown.join(", ")}${entries.length > PREVIEW_MEMBERS ? ", …" : ""}}`;
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS - 2)}…}` : text;
}

/**
 * Render a tag value for display. The SDK owns this so every consumer
 * (dashboards, gauges, label widgets, alarm UIs) renders the same way for the
 * same tag — change the rule here and everywhere updates.
 *
 * The function is value-shape aware: booleans render as TRUE/FALSE, numbers
 * use the tag's numeral-style pattern (`0,0.00`, `0.0%`, etc.), objects
 * collapse to `{…}` / `[…]`, and everything else is coerced to string.
 */
export function formatTagValue(
  msg: TagValueMessage | undefined | null,
  tag?: Pick<Tag, "numeric"> | null,
  options: FormatTagValueOptions = {},
): string {
  const opts = { ...DEFAULTS, ...options };
  if (!msg) return opts.fallback;

  if (opts.preferServer && msg.formattedValue) return msg.formattedValue;

  const value = msg.value;
  if (value === null || value === undefined) return opts.fallback;

  const pattern = opts.format ? (msg.format ?? tag?.numeric?.formatString ?? undefined) : undefined;
  const unit = opts.unit ? (msg.unit ?? tag?.numeric?.engUnit ?? undefined) : undefined;

  return formatScalarValue(value, { formatString: pattern, unit });
}

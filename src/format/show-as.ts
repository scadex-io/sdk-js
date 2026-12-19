/**
 * How a tag's value is shown ("Show as"), kept in the tag's `numeric.formatString` so nothing on the gateway changes:
 *
 *   ""  or a numeral pattern ("0.0", "0,0")   number             the value, formatted
 *   "bits"                                    bits               a whole number as its binary digits
 *   "color"                                   color              the value IS a colour: "#FF8800", "rgb(…)", or an int RGB
 *   "colors:{…json…}"                         colorMap           the value gets a colour (and maybe a word) by rules
 *
 * A colour-by-value setting is `colors:` followed by JSON: `{"rules":[{"op":"=","value":"1","color":"running","label":"Running"}],
 * "format":"0.0"}`. Rules are tried in order and the first that holds wins; an `else` rule catches the rest. A rule's colour is
 * a theme status name (running, info, warning, intervention, alarm, inactive, signal), which follows light and dark mode, or a
 * hex colour.
 */

export const BITS_FORMAT = "bits";
export const COLOR_FORMAT = "color";
export const COLOR_MAP_PREFIX = "colors:";

export type ColorRuleOp = "=" | "!=" | ">" | ">=" | "<" | "<=" | "else";
export interface ColorRule {
  op: ColorRuleOp;
  /** Compared with the value: as a number when both are numbers, else as text (true/false for booleans). Unused by `else`. */
  value?: string;
  /** A theme status name (see COLOR_TOKENS) or a hex colour. */
  color: string;
  /** Said instead of (or beside) the value, such as "Running" for 1. */
  label?: string;
}

export type ShowAs =
  | { kind: "number"; pattern: string }
  | { kind: "bits" }
  | { kind: "color" }
  | { kind: "colorMap"; rules: ColorRule[]; pattern?: string; /** Show the rule's label in place of the value. */ labelOnly?: boolean };

export type ShowAsKind = ShowAs["kind"];

/** The theme colours a rule can use by name: they follow light and dark mode. */
export const COLOR_TOKENS = ["running", "info", "warning", "intervention", "alarm", "inactive", "signal"] as const;
export type ColorToken = (typeof COLOR_TOKENS)[number];

const OPS: ColorRuleOp[] = ["=", "!=", ">", ">=", "<", "<=", "else"];

/** What a stored format string asks for. Anything unreadable falls back to a plain number pattern. */
export function parseShowAs(formatString: string | null | undefined): ShowAs {
  const raw = (formatString ?? "").trim();
  if (raw === BITS_FORMAT) return { kind: "bits" };
  if (raw === COLOR_FORMAT) return { kind: "color" };
  if (raw.startsWith(COLOR_MAP_PREFIX)) {
    try {
      const parsed = JSON.parse(raw.slice(COLOR_MAP_PREFIX.length)) as { rules?: unknown; format?: unknown; labelOnly?: unknown };
      const rules = Array.isArray(parsed.rules)
        ? parsed.rules.flatMap((rule): ColorRule[] => {
          if (!rule || typeof rule !== "object") return [];
          const r = rule as Record<string, unknown>;
          const op = OPS.includes(r.op as ColorRuleOp) ? (r.op as ColorRuleOp) : "=";
          if (typeof r.color !== "string" || !r.color) return [];
          return [{
            op,
            value: r.value === undefined || r.value === null ? undefined : String(r.value),
            color: r.color,
            label: typeof r.label === "string" && r.label ? r.label : undefined,
          }];
        })
        : [];
      return {
        kind: "colorMap",
        rules,
        pattern: typeof parsed.format === "string" && parsed.format.trim() ? parsed.format : undefined,
        labelOnly: parsed.labelOnly === true || undefined,
      };
    } catch {
      return { kind: "colorMap", rules: [] };
    }
  }
  return { kind: "number", pattern: raw };
}

/** The format string that stores a Show as choice. */
export function stringifyShowAs(showAs: ShowAs): string {
  switch (showAs.kind) {
    case "bits": return BITS_FORMAT;
    case "color": return COLOR_FORMAT;
    case "colorMap": {
      const body: Record<string, unknown> = {
        rules: showAs.rules.map(rule => ({
          op: rule.op,
          ...(rule.op === "else" ? {} : { value: rule.value ?? "" }),
          color: rule.color,
          ...(rule.label ? { label: rule.label } : {}),
        })),
      };
      if (showAs.pattern?.trim()) body.format = showAs.pattern.trim();
      if (showAs.labelOnly) body.labelOnly = true;
      return COLOR_MAP_PREFIX + JSON.stringify(body);
    }
    default: return showAs.pattern;
  }
}

/** True when a format string is one of the Show as keywords rather than a numeral pattern. */
export function isShowAsKeyword(formatString: string | null | undefined): boolean {
  return parseShowAs(formatString).kind !== "number";
}

const asNumber = (value: unknown): number | null => {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value);
  return null;
};
const asText = (value: unknown): string => (typeof value === "boolean" ? (value ? "true" : "false") : String(value ?? "")).trim().toLowerCase();

/** Does a rule hold for a value? */
export function ruleHolds(rule: ColorRule, value: unknown): boolean {
  if (rule.op === "else") return true;
  if (value === null || value === undefined) return false;
  const want = rule.value ?? "";
  // booleans compare as words or as 1/0, whichever the rule was written with
  if (typeof value === "boolean" && (rule.op === "=" || rule.op === "!=")) {
    const w = want.trim().toLowerCase();
    const truthy = ["true", "1", "on", "yes"].includes(w);
    const falsy = ["false", "0", "off", "no"].includes(w);
    if (truthy || falsy) return (value === truthy) === (rule.op === "=");
  }
  const a = asNumber(value);
  const b = asNumber(want);
  if (a !== null && b !== null) {
    switch (rule.op) {
      case "=": return a === b;
      case "!=": return a !== b;
      case ">": return a > b;
      case ">=": return a >= b;
      case "<": return a < b;
      case "<=": return a <= b;
    }
  }
  const x = asText(value);
  const y = want.trim().toLowerCase();
  switch (rule.op) {
    case "=": return x === y;
    case "!=": return x !== y;
    case ">": return x > y;
    case ">=": return x >= y;
    case "<": return x < y;
    case "<=": return x <= y;
  }
  return false;
}

/** The first rule that holds for a value, or null. */
export function matchColorRule(rules: readonly ColorRule[], value: unknown): ColorRule | null {
  for (const rule of rules) if (ruleHolds(rule, value)) return rule;
  return null;
}

/**
 * A value that is a colour, as "#rrggbb" (or "#rrggbbaa"), or null when it isn't one. Reads "#rgb", "#rrggbb", "#rrggbbaa",
 * "rgb(r, g, b)" / "rgba(…)", and whole numbers as 0xRRGGBB (how most PLCs and WinCC keep a colour).
 */
export function valueAsColor(value: unknown): string | null {
  const hex2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  if (typeof value === "number" || typeof value === "bigint") {
    const n = Number(value);
    if (!Number.isInteger(n) || n < 0 || n > 0xffffffff) return null;
    if (n > 0xffffff) return `#${(n >>> 8).toString(16).padStart(6, "0")}${hex2(n & 0xff)}`;
    return `#${n.toString(16).padStart(6, "0")}`;
  }
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase();
  // Digits alone are a number (0xRRGGBB written in decimal); hex needs a "#" or a letter in it.
  if (/^\d+$/.test(text)) return valueAsColor(Number(text));
  let m = /^#?([0-9a-f]{3})$/.exec(text);
  if (m) return `#${m[1]!.split("").map(c => c + c).join("")}`;
  m = /^#?([0-9a-f]{6}|[0-9a-f]{8})$/.exec(text);
  if (m) return `#${m[1]}`;
  m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*(?:[,/]\s*(\d*(?:\.\d+)?%?)\s*)?\)$/.exec(text);
  if (m) {
    const alpha = m[4] ? (m[4].endsWith("%") ? Number(m[4].slice(0, -1)) / 100 : Number(m[4])) : 1;
    return `#${hex2(+m[1]!)}${hex2(+m[2]!)}${hex2(+m[3]!)}${alpha < 1 ? hex2(alpha * 255) : ""}`;
  }
  return null;
}

/** A rule colour as CSS: theme names become the theme's status colour (signal is the accent), hex stays hex. */
export function colorCss(color: string): string {
  const token = color.trim().toLowerCase();
  if (token === "signal") return "var(--signal)";
  if ((COLOR_TOKENS as readonly string[]).includes(token)) return `var(--status-${token})`;
  return color;
}

/**
 * A colour picked in the UI ("#rrggbb"), as the value to write back: a number (0xRRGGBB) when the tag holds its colour as a
 * number, else the hex text. `like` is the tag's current value (or its data type's kind); when unknown, text.
 */
export function colorToValue(hex: string, like: unknown): string | number {
  const m = /^#?([0-9a-f]{6})/i.exec(hex.trim());
  if (!m) return hex;
  if (typeof like === "number" || typeof like === "bigint" || like === "number") return parseInt(m[1]!, 16);
  return `#${m[1]!.toUpperCase()}`;
}

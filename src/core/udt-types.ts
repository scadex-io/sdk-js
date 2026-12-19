import type { UdtMember, UdtParameter, UdtType } from "../types/index.js";
import { buildBuiltins, normalizeParamKey, substituteParams, type SubstituteCtx } from "./index.js";

/**
 * A type can extend another. Its own `members` and `parameters` are the rows it stores; `effectiveMembers` and
 * `effectiveParameters` are everything it has once the types it extends are merged in, and are present only then.
 * Anything that asks what an instance of a type contains reads these.
 */
export const effectiveMembers = (type: Pick<UdtType, "members" | "effectiveMembers">): UdtMember[] =>
  type.effectiveMembers ?? type.members;

export const effectiveParameters = (type: Pick<UdtType, "parameters" | "effectiveParameters">): UdtParameter[] =>
  type.effectiveParameters ?? type.parameters;

type TypeLink = Pick<UdtType, "id" | "path" | "parentTypeId">;

/** Whether the type is `ancestorPath` itself or extends it, directly or through other types. */
export function typeIsOrExtends(type: TypeLink, ancestorPath: string, all: readonly TypeLink[]): boolean {
  const byId = new Map(all.map(t => [t.id, t]));
  const seen = new Set<string>();
  for (let current: TypeLink | undefined = type; current && !seen.has(current.id); current = current.parentTypeId ? byId.get(current.parentTypeId) : undefined) {
    if (current.path === ancestorPath) return true;
    seen.add(current.id);
  }
  return false;
}

/** The paths of every type that extends `path`, directly or not. A type can't be offered one of these as its own parent. */
export function descendantTypePaths(path: string, all: readonly TypeLink[]): Set<string> {
  return new Set(all.filter(t => t.path !== path && typeIsOrExtends(t, path, all)).map(t => t.path));
}

/**
 * What the {placeholders} resolve with for the tag at `memberKey` inside an instance, a member of the type or a tag added to the
 * instance alike: the gateway's UdtResolutionService.BuildContextFor. Inside a nested type that is what the nesting member hands
 * down (and what the instance sets for it, as "Cond.ID"); elsewhere the instance's own values over the type's defaults.
 */
export function memberSubstituteCtx(
  type: Pick<UdtType, "members" | "effectiveMembers" | "parameters" | "effectiveParameters" | "rootMemberKey">,
  instanceParams: Record<string, string>,
  instancePath: string,
  memberKey: string,
): SubstituteCtx {
  const members = effectiveMembers(type);
  const segments = memberKey.split(".");
  let handed: Record<string, string> | null = null;
  let instanceOverrides: Record<string, string> | null = null;
  let nestingKey: string | null = null;
  for (let length = 1; length < segments.length; length++) {
    const prefix = segments.slice(0, length).join(".");
    const ancestor = members.find(m => m.memberPath === prefix && m.kind === "udt");
    if (!ancestor) continue;
    if (ancestor.memberParams && Object.keys(ancestor.memberParams).length > 0) handed = ancestor.memberParams;
    const picked = Object.entries(instanceParams).filter(([k]) => k.startsWith(prefix + ".")).map(([k, v]) => [k.slice(prefix.length + 1), v]);
    instanceOverrides = picked.length > 0 ? Object.fromEntries(picked) : null;
    nestingKey = prefix;
    break; // the first nested type above it
  }

  const builtins = buildBuiltins(instancePath, memberKey, type.rootMemberKey);
  const nestingBuiltins = nestingKey === null ? builtins : buildBuiltins(instancePath, nestingKey, type.rootMemberKey);
  const fill = (b: Record<string, string>) => (value: string) => substituteParams(value, { params: {}, paramDefaults: {}, builtins: b }) ?? value;
  const builtin = fill(builtins);
  const nestingBuiltin = fill(nestingBuiltins);
  const resolvedInstance = Object.fromEntries(Object.entries(instanceParams).map(([k, v]) => [k, builtin(v)]));
  const defaults = Object.fromEntries(effectiveParameters(type).map(p => [normalizeParamKey(p.name), builtin(p.defaultValue ?? "")]));

  if (handed === null && instanceOverrides === null) return { params: resolvedInstance, paramDefaults: defaults, builtins };
  const outer: SubstituteCtx = { params: resolvedInstance, paramDefaults: defaults, builtins: nestingBuiltins };
  const params = { ...resolvedInstance };
  for (const [k, v] of Object.entries(handed ?? {})) params[k] = nestingBuiltin(substituteParams(v, outer) ?? v);
  for (const [k, v] of Object.entries(instanceOverrides ?? {})) params[k] = nestingBuiltin(v);
  return { params, paramDefaults: defaults, builtins };
}

/**
 * Every name a {placeholder} can use, with what it stands for: an expression script's `params`. The same lookup as
 * substituteParams (parameters, then built-ins, then defaults), so `params.ID` and `"{ID}"` always agree.
 */
export const scriptParamValues = (ctx: SubstituteCtx): Record<string, string> =>
  // A value the instance sets for a nested type ("Cond.ID") is that type's, not a name a placeholder can use here.
  Object.fromEntries(Object.entries({ ...ctx.paramDefaults, ...ctx.builtins, ...ctx.params }).filter(([name]) => PLACEHOLDER_NAME.test(name)));

const PLACEHOLDER_NAME = /^[A-Za-z_]\w*$/;

/**
 * The data type each parameter is declared with for the tag at `memberKey` inside an instance of `type`: the type's own, and inside
 * a nested type that type's for the names it declares. The gateway's UdtResolutionService.ParamTypesAsync.
 */
export function paramDataTypes(
  type: Pick<UdtType, "members" | "effectiveMembers" | "parameters" | "effectiveParameters">,
  memberKey: string,
  types: readonly Pick<UdtType, "path" | "parameters" | "effectiveParameters">[],
): Record<string, string> {
  const out = Object.fromEntries(effectiveParameters(type).map(p => [normalizeParamKey(p.name), p.dataType]));
  const segments = memberKey.split(".");
  for (let length = 1; length < segments.length; length++) {
    const prefix = segments.slice(0, length).join(".");
    const ancestor = effectiveMembers(type).find(m => m.memberPath === prefix && m.kind === "udt");
    if (!ancestor) continue;
    const nested = ancestor.typeRef ? types.find(t => t.path === ancestor.typeRef) : undefined;
    for (const p of nested ? effectiveParameters(nested) : []) out[normalizeParamKey(p.name)] = p.dataType;
    break;
  }
  return out;
}

/** What a parameter's value is in a script, by its declared data type. */
export type ScriptParamKind = "string" | "number" | "boolean";

/** The kind a declared data type gives a script ("Server" is the old name of "OPC-UA Server", which is a name: text). */
export function scriptParamKind(dataType: string | null | undefined): ScriptParamKind {
  switch ((dataType ?? "").trim().toLowerCase()) {
    case "integer": case "int": case "long": case "float": case "double": case "number": case "real": return "number";
    case "boolean": case "bool": return "boolean";
    default: return "string";
  }
}

const isConnectionType = (dataType: string | null | undefined) =>
  ["opc-ua server", "server", "mqtt broker"].includes((dataType ?? "").trim().toLowerCase());

/**
 * A parameter's text as a script reads it in `params`: a number for Integer or Float, true or false for Boolean, the connection's
 * name for an OPC-UA Server or MQTT Broker, text for the rest. What its type can't read stays text. The gateway's ScriptParamTyping.
 */
export function scriptParamValue(dataType: string | null | undefined, text: string, connectionName: (id: string) => string | undefined): string | number | boolean {
  const trimmed = text.trim();
  const kind = (dataType ?? "").trim().toLowerCase();
  if (kind === "integer" || kind === "int" || kind === "long") return /^[+-]?\d+$/.test(trimmed) && Number.isSafeInteger(Number(trimmed)) ? Number(trimmed) : text;
  if (scriptParamKind(dataType) === "number") {
    const number = Number(trimmed);
    return trimmed !== "" && Number.isFinite(number) && /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(trimmed) ? number : text;
  }
  if (scriptParamKind(dataType) === "boolean") {
    const lower = trimmed.toLowerCase();
    return lower === "true" || lower === "1" ? true : lower === "false" || lower === "0" ? false : text;
  }
  if (isConnectionType(dataType)) return trimmed === "" ? "" : connectionName(trimmed) ?? text;
  return text;
}

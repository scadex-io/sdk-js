import type { UdtMember, UdtParameter } from "../types/index.js";

const MAX_DEPTH = 6;
const MAX_LEAVES = 200;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A key can be a path segment only if it holds no dots or brackets, which the property path would read as steps. */
function usableKey(key: string): boolean {
  return key.length > 0 && !/[.[\]]/.test(key);
}

function memberName(key: string): string {
  return key.replace(/[^\w-]+/g, "_");
}

/**
 * What an instance of the type needs to know: which server, and which node. The node defaults to the instance's own
 * name, so a tag named after a node reads that node, and the server is the one the structure was found on.
 */
export function structureParameters(serverId: string): UdtParameter[] {
  return [
    { name: "OPCUA", dataType: "OPC-UA Server", defaultValue: serverId },
    { name: "ID", dataType: "String", defaultValue: "{InstanceName}" },
  ];
}

/** Where a member at this path finds the document: beside it, or up one folder for each level it sits in. */
export function documentSource(memberPath: string): string {
  const depth = memberPath.split(".").length - 1;
  return `${depth === 0 ? "./" : "../".repeat(depth)}{RootMember}`;
}

/** The document is bound through these, so the type isn't tied to the one variable it was made from. */
export const STRUCTURE_BINDING = { nodeId: "{ID}", serverRef: "{OPCUA}" } as const;

export interface StructureMembers {
  /** The member that holds the whole structure. The type's root member. */
  documentPath: string;
  members: UdtMember[];
  /** Fields left out, with the reason, so the person can see what the type doesn't cover. */
  skipped: string[];
}

/**
 * Turns the value of a structured OPC UA variable into the members of a UDT type: one member bound to the variable
 * itself, holding the whole structure, and one derived member for each field beneath it. A structure inside a
 * structure becomes a folder, because the member path carries its name. Returns null if the value isn't a structure.
 */
export function structureMembers(value: unknown, binding: { nodeId: string; serverRef: string } = STRUCTURE_BINDING): StructureMembers | null {
  if (!isPlainObject(value) || Object.keys(value).length === 0) return null;

  const used = new Set<string>();
  const members: UdtMember[] = [];
  const skipped: string[] = [];
  let leaves = 0;

  const reserve = (path: string): string => {
    let candidate = path;
    while (used.has(candidate.toLowerCase())) candidate += "_";
    used.add(candidate.toLowerCase());
    return candidate;
  };

  // Member names can't repeat, so the document takes a name no field uses.
  const topNames = new Set(Object.keys(value).map(key => memberName(key).toLowerCase()));
  let documentName = "doc";
  while (topNames.has(documentName.toLowerCase())) documentName += "_";
  used.add(documentName.toLowerCase());
  members.push({ memberPath: documentName, kind: "opcua", nodeId: binding.nodeId, serverRef: binding.serverRef });

  const walk = (node: Record<string, unknown>, memberPrefix: string, propertyPrefix: string, depth: number) => {
    for (const [key, child] of Object.entries(node)) {
      const label = propertyPrefix ? `${propertyPrefix}.${key}` : key;
      if (!usableKey(key)) { skipped.push(`${label}: the name has a dot or bracket`); continue; }
      const memberPath = reserve(memberPrefix ? `${memberPrefix}.${memberName(key)}` : memberName(key));
      if (isPlainObject(child) && Object.keys(child).length > 0 && depth + 1 < MAX_DEPTH) {
        walk(child, memberPath, label, depth + 1);
        continue;
      }
      if (leaves >= MAX_LEAVES) { skipped.push(`${label}: the type is limited to ${MAX_LEAVES} fields`); continue; }
      leaves++;
      // {RootMember} and {TagPath} are filled in per instance, so renaming the root or a member doesn't break the field.
      // The path only goes in literally when the member was renamed to a safe name and no longer matches the field.
      members.push({
        memberPath, kind: "derived", sourceTag: documentSource(memberPath),
        property: memberPath === label ? "{TagPath}" : label,
      });
    }
  };
  walk(value, "", "", 0);

  return { documentPath: documentName, members, skipped };
}

/**
 * The scanned node's id with only its own name swapped for {ID}: `ns=3;s="Motors"."M001"` becomes
 * `ns=3;s="Motors"."{ID}"`. An id that doesn't end in a quoted name can't be split that way, so it becomes {ID} whole.
 */
export function nodeIdTemplate(scannedNodeId: string): string {
  const match = /^(.*\.)"[^"]*"$/.exec(scannedNodeId) ?? /^(ns=\d+;s=)"[^"]*"$/.exec(scannedNodeId);
  return match ? `${match[1]}"{ID}"` : "{ID}";
}

/**
 * Members for the variables found beneath an object, bound through the type's parameters instead of to fixed nodes.
 * Each node id keeps its path and only the scanned object's own name becomes {ID}, so a child at
 * `ns=3;s="Motors"."M001"."Freq"."Act"` is `ns=3;s="Motors"."{ID}"."Freq"."Act"`. A variable that doesn't sit under
 * the scanned node keeps its own node id, because nothing ties it to {ID}. With `documentName`, a first member reads
 * the scanned node itself, which holds the whole structure.
 */
export function parameterizedVariableMembers(
  variables: { relativePath: string; nodeId: string }[],
  scannedNodeId: string,
  documentName?: string,
): UdtMember[] {
  const template = nodeIdTemplate(scannedNodeId);
  // A variable with variables beneath it is a container, so it becomes a folder rather than a tag of its own.
  const containers = new Set<string>();
  for (const variable of variables) {
    const parts = variable.relativePath.split(".");
    for (let length = 1; length < parts.length; length++) containers.add(parts.slice(0, length).join("."));
  }
  const members: UdtMember[] = variables.map(variable => containers.has(variable.relativePath)
    ? { memberPath: variable.relativePath, kind: "folder" }
    : {
      memberPath: variable.relativePath,
      kind: "opcua",
      nodeId: variable.nodeId.startsWith(scannedNodeId) ? `${template}${variable.nodeId.slice(scannedNodeId.length)}` : variable.nodeId,
      serverRef: STRUCTURE_BINDING.serverRef,
    });
  if (documentName) members.unshift({ memberPath: documentName, kind: "opcua", nodeId: template, serverRef: STRUCTURE_BINDING.serverRef });
  return members;
}

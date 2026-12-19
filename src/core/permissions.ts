import { isProviderRoot, splitTagPath } from "./tag-paths.js";

/**
 * What a principal holds of one capability, as the gateway reports it in `whoami`:
 * - `everywhere`: an allow with scope `""` and no deny at all, so no path is refused;
 * - `allow`: the scopes that allow it (`""` is everywhere);
 * - `deny`: the scopes that refuse it. A deny wins over every allow.
 */
export interface CapabilityAccess {
  everywhere: boolean;
  allow: string[];
  deny: string[];
}

/** Every capability a principal holds anywhere. A capability that is not in it is not held. */
export type Permissions = Record<string, CapabilityAccess>;

/**
 * Whether a rule's scope covers a tag path. `""` covers everything, `[Plant]` everything in that provider, and `[Plant]A.B` that node
 * and everything below it (`[Plant]A.B.C`, never `[Plant]A.Bc`). Paths are the canonical ones the gateway sends.
 */
export function covers(scope: string, path: string): boolean {
  if (scope === "") return true;
  if (isProviderRoot(scope)) return splitTagPath(path).provider === splitTagPath(scope).provider;
  return path === scope || path.startsWith(`${scope}.`);
}

/**
 * Whether a principal may use a capability, optionally at a tag path. Without a path: held, and not refused everywhere. With one:
 * no deny covers it and an allow does. The gateway is the only enforcement; this is for not offering what would be refused.
 */
export function can(permissions: Permissions | null | undefined, capability: string, path?: string): boolean {
  const access = permissions?.[capability];
  if (!access) return false;
  if (path === undefined) return !access.deny.includes("");
  if (access.deny.some(scope => covers(scope, path))) return false;
  return access.allow.some(scope => covers(scope, path));
}

/** Whether no path can be refused for a capability, so a list needn't be filtered by it. */
export const isUnrestricted = (permissions: Permissions | null | undefined, capability: string): boolean =>
  permissions?.[capability]?.everywhere === true;

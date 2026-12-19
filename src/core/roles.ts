/**
 * Gateway roles. Each one can do everything the one before it can. The gateway enforces
 * them; a client only uses them to avoid offering what would be refused.
 */
export const ROLES = ["viewer", "operator", "engineer", "admin"] as const;

export type Role = (typeof ROLES)[number];

/** Anything else, such as a session from a gateway without roles, counts as the lowest role. */
export const parseRole = (role: unknown): Role =>
  ROLES.includes(role as Role) ? (role as Role) : "viewer";

export const hasRole = (role: Role, minimum: Role): boolean =>
  ROLES.indexOf(role) >= ROLES.indexOf(minimum);

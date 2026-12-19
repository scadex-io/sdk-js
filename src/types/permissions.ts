import type { Role } from "../core/roles.js";
import type { Permissions } from "../core/permissions.js";

/**
 * One of the four names the gateway keeps for what a principal can do as a whole: `viewer`, `operator`, `engineer`, `admin`.
 * A principal is at a tier when it holds every capability of the starter role of that name. Module code, `module.json` access
 * and named queries still speak in tiers; a principal that holds less than `viewer` has none (null).
 */
export type Tier = Role;

/** Whether a capability applies to the whole gateway or can be limited to a provider or a branch of the tag tree. */
export type CapabilityScopeKind = "gateway" | "tag";

/** One thing the gateway can allow or refuse, from `permissions.catalogue()`. */
export interface Capability {
  id: string;
  group: string;
  label: string;
  description: string;
  scope: CapabilityScopeKind;
  /** Only an administrator had it before roles were editable. A role holding one can't be given to an outside sign-in. */
  sensitive: boolean;
  /** An API key can hold a role with it, but the gateway never lets a key use it. */
  personOnly: boolean;
}

export type RuleEffect = "allow" | "deny";

/**
 * `scope` is `""` (everywhere; the only value for a gateway capability), `[Provider]` or `[Provider]Path.To.Node` (that node and
 * everything below it). A deny wins over any allow.
 */
export interface Rule {
  effect: RuleEffect;
  capability: string;
  scope: string;
}

/**
 * A role someone holds: enough to name it and to draw it. Lists of roles come highest first. (Left out by a gateway from before
 * roles had a colour and a place in the list.)
 */
export interface RoleRef {
  id: string;
  name: string;
  /** `#rrggbb`, or empty for none. */
  color?: string;
  /** Where it stands in the list: 0 is the top. A role outranks every role with a higher number. */
  position?: number;
}

/**
 * A role: a name and a list of rules. (Not `Role`, which is the compatibility tier.) The starter roles `viewer`, `operator`,
 * `engineer` and `admin` are ordinary ones with those ids; every other role's id is a guid.
 */
export interface GatewayRole extends RoleRef {
  color: string;
  position: number;
  /**
   * Whether the person asking may change, delete, give or take away this role: it stands below their highest role, or they hold the
   * role at the very top. Rank decides who may manage a role; it never changes what a role allows or denies.
   */
  canManage: boolean;
  description: string;
  rules: Rule[];
  userCount: number;
  keyCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface GatewayRoleInput {
  name: string;
  description?: string;
  /** `#rrggbb`, or `""` for none. Left out on a change, the colour stays. A new role starts at the bottom of the list. */
  color?: string;
  rules: Rule[];
  /** Create only: the id of a role whose rules to start with. */
  copyFrom?: string;
}

export interface AccessCheck {
  allowed: boolean;
  capability: string;
  path: string | null;
  /** The rule that settled it: the deny that refused, or the first allow that let it through. Null when nothing allows it. */
  decidedBy: { roleId: string; roleName: string; effect: RuleEffect; scope: string } | null;
  /** In words, for example "denied by Line A operator: deny tag.write [Plant1]Line A.Safety" or "no role allows this". */
  reason: string;
}

/** A rule as it reads at one scope: the effect and the capability, the scope being the one asked about. */
export interface TagAccessRule {
  effect: RuleEffect;
  capability: string;
}

/** A rule of the same role at another scope: `""` is everywhere, otherwise `[Provider]` or `[Provider]Path.To.Node`. */
export interface TagAccessScopedRule extends TagAccessRule {
  scope: string;
}

/** What one role says about a tag, from `roles.tagAccess(path)`. */
export interface TagAccessRole extends RoleRef {
  color: string;
  position: number;
  /** Whether the person asking may change what this role says here (see `GatewayRole.canManage`). */
  canManage: boolean;
  userCount: number;
  keyCount: number;
  /** Its rules at exactly this tag. */
  rules: TagAccessRule[];
  /** Its tag-capability rules at a wider scope (the provider, a branch above this tag, everywhere). */
  inherited: TagAccessScopedRule[];
  /** Its rules at a narrower scope, inside this tag. */
  below: TagAccessScopedRule[];
}

/** Every role and what it says about one tag. `path` is the scope text the gateway read the question as, `[Provider]Path.To.Node`. */
export interface TagAccess {
  path: string;
  /** Every role, the starter roles first. */
  roles: TagAccessRole[];
}

/** One rule to set at a tag: the role it belongs to, and what it says. */
export interface TagAccessRuleInput extends TagAccessRule {
  roleId: string;
}

/** Someone signed in as another person: who they really are. */
export interface Impersonator {
  id: string;
  name: string;
  email: string;
}

/** How a set of roles resolves for one capability: see `roles.effective`. */
export type EffectiveState = "allowed" | "limited" | "denied" | "none" | "refused";

export interface EffectiveCapability {
  id: string;
  group: string;
  label: string;
  scope: CapabilityScopeKind;
  /**
   * `allowed`: everywhere, nothing cut out. `limited`: allowed somewhere, with a scope or a deny cutting into it. `denied`: a deny and no
   * allow left. `none`: nothing allows it. `refused`: it needs a person, and the subject is an API key.
   */
  state: EffectiveState;
  /** The scopes that allow it (`""` is everywhere) and the ones that deny it, as `[Provider]Path.To.Node`. */
  allow: string[];
  deny: string[];
  /** The roles whose rules say something about it. */
  by: string[];
}

/** What a role, a person or an API key comes to, from `roles.effective`. */
export interface AccessEffective {
  subject: { kind: "role" | "user" | "key"; id: string; name: string; roles: RoleRef[] };
  capabilities: EffectiveCapability[];
}

/** One start or stop of being signed in as someone else, from `impersonation.log`. */
export interface ImpersonationEntry {
  at: string;
  event: "start" | "stop";
  actor: { id: string; name: string | null };
  target: { id: string; name: string | null };
}

/** Who is asking, for a signed-in person and an API key alike (`GET /api/v1/whoami`). */
export interface WhoAmI {
  kind: "user" | "apiKey";
  id: string | null;
  name: string | null;
  /** Set while someone else is signed in as this person: who it really is. */
  impersonatedBy?: Impersonator | null;
  /** The compatibility tier, or null when the principal holds less than the lowest. */
  role: Tier | null;
  roles: RoleRef[];
  permissions: Permissions;
}

/** Which of a principal to ask `access.check` about. */
export interface AccessCheckQuery {
  userId?: string;
  keyId?: string;
  capability: string;
  path?: string;
}

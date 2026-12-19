/**
 * The licensing service: module io.scadex.licensing, which runs on the company's collector gateway and issues licences. Its staff routes are
 * an administrator's of that gateway; a customer's gateway has no such module. Everything here is under /api/v1/modules/io.scadex.licensing.
 */

export type ServiceLicenceKind = "commercial" | "evaluation" | "internal";

/**
 * Whether a code makes a licence of its own or adds to one an installation already has. A `new` code is the activation code of a licence made
 * before anyone had an installation for it; an `upgrade` code is an add-on code.
 */
export type ServiceVoucherMode = "new" | "upgrade";

/** `unbound`: made, and waiting to be claimed with its activation code; `bound`: for one installation; `any`: an internal licence for any installation. */
export type ServiceLicenceState = "unbound" | "bound" | "any";

export type ServiceVendorStatus = "active" | "suspended";

/** Whether the service can sign a licence right now. It can't without the issuer's key and certificate in the module's data directory. */
export interface ServiceHealth {
  status: string;
  issuing: boolean;
}

/**
 * What a licence entitles, until when if it ends, and which features. The id is a bundle (`core`), a module's id, a prefix ending in `.*`
 * (`io.scadex.driver.*`, every module under it) or `*`, everything its giver publishes. It only ever covers modules its giver signed.
 */
export interface ServiceEntitlementInput {
  id: string;
  expiresAt?: string | null;
  features?: string[];
}

/** One entitlement of a licence as the service lists it: who gave it (`scadex` or a vendor) and how it came to be there. */
export interface ServiceEntitlementRow {
  id: string;
  grantedBy: string;
  expiresAt: string | null;
  features: string[];
  /** `staff`, `voucher` or `vendor`. */
  source: string;
  reference: string | null;
}

/** A licence the service holds. Never its activation code: that is shown once, when it is made. */
export interface ServiceLicenceRow {
  licenceId: string;
  customer: string;
  /** The installation it is for, `*` for any (an internal licence), or null while it waits to be claimed. */
  instanceId: string | null;
  state: ServiceLicenceState;
  kind: ServiceLicenceKind;
  supportUntil: string | null;
  expiresAt: string | null;
  /** The version. 0 while the licence is not claimed and has no signed file. */
  serial: number;
  createdAt: string;
  updatedAt: string;
  claimedAt: string | null;
  batch: string | null;
  note: string | null;
  /** For a licence not claimed yet: the support and (an evaluation) days that start counting when it is claimed. */
  supportMonths: number;
  evaluationDays: number | null;
  /** A commercial licence made by a code: the months it lasts from the day it is claimed. Null for one with no term. */
  termMonths?: number | null;
  entitlements: ServiceEntitlementRow[];
}

/** What the licences are asked for. */
export interface ServiceLicenceQuery {
  limit?: number;
  state?: ServiceLicenceState;
  batch?: string;
  /** Matches the customer, the licence id and the installation id, in any case. */
  q?: string;
}

/**
 * Issue a licence for an installation (`instanceId`, or `*` for any, for an internal licence only). An evaluation says when it ends (`expiresAt`);
 * no other kind has one.
 */
export interface ServiceLicenceInput {
  customer: string;
  instanceId: string;
  kind?: ServiceLicenceKind;
  entitlements: ServiceEntitlementInput[];
  supportUntil?: string | null;
  expiresAt?: string | null;
  note?: string | null;
}

/** Make licences that no installation has claimed yet, each with an activation code. An evaluation says `evaluationDays` or `expiresAt`. */
export interface ServiceUnclaimedInput {
  /** 1 to 1000. */
  count?: number;
  batch?: string;
  customer?: string | null;
  kind?: ServiceLicenceKind;
  entitlements: ServiceEntitlementInput[];
  /** 0 to 120: counted from the day it is claimed. */
  supportMonths?: number;
  evaluationDays?: number;
  /** A commercial licence lasts this many months from the day it is claimed. Leave out for a licence for good. */
  termMonths?: number;
  supportUntil?: string | null;
  expiresAt?: string | null;
  note?: string | null;
}

/** The licences just made, each with its code: the only time the codes exist in a form a person can read. */
export interface ServiceUnclaimedIssued {
  batch: string;
  count: number;
  licences: { licenceId: string; code: string }[];
}

/**
 * A change to a licence; every field is optional and what is left out stays. `entitlements` replaces what Scadex's staff gave (what a vendor gave is
 * never touched), `null` clears a date or the note, `serial` is the version being edited (a 409 `stale` when it is no longer the current one).
 * `instanceId` moves a licence to another installation or `*`; it cannot unbind one.
 */
export interface ServiceLicenceEdit {
  customer?: string;
  kind?: ServiceLicenceKind;
  supportUntil?: string | null;
  expiresAt?: string | null;
  note?: string | null;
  instanceId?: string;
  entitlements?: ServiceEntitlementInput[];
  supportMonths?: number;
  evaluationDays?: number | null;
  serial?: number;
}

/** What an edit made. A licence that is not claimed yet has serial 0 and no file; an edit that changes nothing says `changed: false`. */
export interface ServiceEdited {
  licenceId: string;
  serial: number;
  file?: string;
  changed: boolean;
}

/** A new activation code for a licence that has not been claimed. Shown once. */
export interface ServiceActivationCode {
  code: string;
}

/** The licence made, with its signed file, which is the thing to hand to the customer. */
export interface ServiceIssued {
  licenceId: string;
  serial: number;
  file: string;
}

/** A code as staff see it (the activation code of an unclaimed licence, or an add-on code). It is never listed: only the batch and what became of it. */
export interface ServiceVoucherRow {
  batch: string;
  mode: ServiceVoucherMode;
  kind: ServiceLicenceKind;
  createdAt: string;
  redeemedAt: string | null;
  licenceId: string | null;
  note: string | null;
}

export interface ServiceMintInput {
  /** 1 to 1000. */
  count?: number;
  batch: string;
  mode?: ServiceVoucherMode;
  kind?: ServiceLicenceKind;
  entitlements: ServiceEntitlementInput[];
  /** 0 to 120. */
  supportMonths?: number;
  /** An evaluation says how many days it lasts (1 to 366); no other kind has them. */
  evaluationDays?: number;
  note?: string | null;
}

/** The codes of a batch just made. This is the only time they exist in a form a person can read: they are never listed again. */
export interface ServiceMinted {
  batch: string;
  count: number;
  codes: string[];
}

export interface ServiceVendor {
  id: string;
  name: string;
  contact: string | null;
  /** The namespaces the vendor's modules live in, each ending with a dot. */
  prefixes: string[];
  bundles: string[];
  status: ServiceVendorStatus;
  createdAt: string;
  /** How many keys it has that are not revoked. */
  keys: number;
}

export interface ServiceVendorInput {
  id: string;
  name: string;
  contact?: string | null;
  prefixes: string[];
  bundles?: string[];
}

/** A vendor as it was just registered (no key count or date yet). */
export type ServiceVendorCreated = Pick<ServiceVendor, "id" | "name" | "contact" | "prefixes" | "bundles" | "status">;

export interface ServiceVendorKey {
  keyId: string;
  label: string | null;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
}

export interface ServiceKeyInput {
  label?: string | null;
  expiresAt?: string | null;
}

/** A vendor key just made. Like a voucher's codes, the only time it exists in a form a person can read. */
export interface ServiceMintedKey {
  key: string;
  note: string;
}

/** What a revocation list withdraws: issuer or vendor keys, and vendors (subjects). */
export interface ServiceRevocationList {
  issuedAt: string;
  keys: string[];
  subjects: string[];
}

/** One line of what was done at the service, and by whom. */
export interface ServiceLedgerRow {
  id: number;
  at: string;
  actor: string;
  keyId: string | null;
  licenceId: string | null;
  moduleId: string | null;
  action: string;
  reference: string | null;
  address: string | null;
  serial: number | null;
  outcome: string;
  detail: string | null;
}

/** The service's own error envelope: `{"error": {...}}`. `fields` names what is wrong with a form; `retryAfterSeconds` comes with a 429. */
export interface ServiceErrorBody {
  error: {
    code: string;
    message: string;
    fields?: { field: string; message: string }[];
    retryAfterSeconds?: number;
  };
}

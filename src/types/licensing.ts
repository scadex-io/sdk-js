/**
 * Where a gateway's licence stands. The words are the gateway's.
 * - `trial`: no licence, and the trial has time left. Everything works.
 * - `trial-expired`: no licence and the trial is used up. Modules that need a licence, the audit log and the tags of other sources
 *   stop; the core (sign-in, this page) keeps running.
 * - `licensed`: a paid or internal licence for this installation. Never stops for licence reasons.
 * - `grace`: a paid licence that was valid stopped validating (its issuer was retired, say, or a file that was only copied into the licenses folder was removed). Everything runs under a banner for a while.
 * - `evaluation`: a time-limited licence from sales. Everything runs until it ends.
 */
export type LicenseState = "trial" | "trial-expired" | "licensed" | "grace" | "evaluation";

export type LicenseKind = "commercial" | "evaluation" | "internal";

/** One thing a licence entitles: a bundle (`core`) or a single module. */
export interface LicenseEntitlement {
  id: string;
  /** `scadex`, or the id of the vendor whose module it is. */
  grantedBy: string;
  /** When the one who gave it said it ends, if they did. Null is for good. */
  expiresAt: string | null;
  /** When it stops working: 21 days after `expiresAt`, which is when a module that ran on it is stopped. Null is for good. */
  stopsAt: string | null;
  features: string[];
}

/** A licence file the gateway holds, and whether it counts. */
export interface LicenseFileInfo {
  licenseId: string;
  serial: number;
  customer: string;
  kind: LicenseKind | "";
  issuedAt: string;
  /** `imported`, or the name of the file that was copied into the licenses folder. */
  source: string;
  counts: boolean;
  /** Why it doesn't count, when it doesn't. */
  reason: string | null;
  /** Who issued it (the subject of the issuer's certificate). */
  issuer: string | null;
}

/** Where the gateway's asking the licensing service for licences stands. */
export interface LicenseOnlineStatus {
  /** The licensing service this gateway asks (the call-home collector unless `licensing.url` in its configuration says another). */
  url: string;
  /** Whether it asks by itself from time to time. That is part of call home, and goes with `callHome.enabled: false`. A person pressing the button works either way. */
  background: boolean;
  lastAttemptAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  nextAttemptAt: string | null;
}

/** What the roots have withdrawn that this gateway knows of, from its build and from the lists the licensing service published: counts of keys and of vendors. */
export interface LicenseRevocations {
  /** When the newest list the gateway holds was made. */
  issuedAt: string;
  /** How many issuer or vendor keys are withdrawn. */
  keys: number;
  /** How many vendors (subjects) are withdrawn. */
  subjects: number;
}

/** A module the licence doesn't name that runs in the trial: it has two hours of its own running time, then stops until a person resets it. */
export interface ModuleTrial {
  id: string;
  lengthSeconds: number;
  remainingSeconds: number;
  expired: boolean;
}

export interface LicensingStatus {
  state: LicenseState;
  /** This installation. A licence names it. */
  instanceId: string;
  /** Whether things that need a licence are held back (a trial that is used up). */
  suspended: boolean;
  /** Why, in the words the tags and logs use ("Trial expired"). */
  detail: string | null;
  trial: { lengthSeconds: number; remainingSeconds: number; resets: number };
  /** The modules on a clock of their own. Absent on a gateway older than the one that has them. */
  moduleTrials?: ModuleTrial[];
  customer: string | null;
  kind: LicenseKind | null;
  evaluationEndsAt: string | null;
  graceEndsAt: string | null;
  /** When the paid licence that stands ends; null when it is for good. Absent on a gateway older than the one that has licences with a term. */
  endsAt?: string | null;
  /** When the paid licence that ran out did, while the gateway is in its grace or its trial after that; otherwise null. */
  endedAt?: string | null;
  entitlements: LicenseEntitlement[];
  files: LicenseFileInfo[];
  /** Absent on a gateway older than the one that can ask for licences. */
  online?: LicenseOnlineStatus | null;
  /** What the roots have withdrawn that this gateway knows of. Null when it knows of no list; absent on a gateway older than the one that keeps them. */
  revocations?: LicenseRevocations | null;
}

export interface LicenseImportResult {
  /** False when the file was understood but isn't taken: another installation, or an older version of what is held. */
  accepted: boolean;
  error: string | null;
  file: LicenseFileInfo | null;
  licensing: LicensingStatus;
}

/** What to take to wherever licences are issued, for a gateway that can't ask for itself. Holds nothing but who this is. */
export interface ActivationRequest {
  product: string;
  instanceId: string;
  instanceName: string | null;
  requestedAt: string;
}

/** A code redeemed at the licensing service: the licence it brought, already taken by the gateway. */
export interface LicenseRedeemResult {
  accepted: true;
  file: LicenseFileInfo | null;
  licensing: LicensingStatus;
}

/** Asking the licensing service for a newer licence. `reached` is false when nothing answered; `taken` is how many newer versions the gateway took. */
export interface LicenseFetchResult {
  reached: boolean;
  found: number;
  taken: number;
  /** How many keys and vendors the list it took newly withdrew: 0 when nothing new. Absent on a gateway older than the one that keeps them. */
  revoked?: number;
  error: string | null;
  licensing: LicensingStatus;
}

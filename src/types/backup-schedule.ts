/** When an automatic backup is made: `daily` at a time of day in the gateway's own time zone (`time`, `HH:mm`), or `every` so many `hours`. */
export type BackupFrequency =
  | { kind: "daily"; time: string; hours?: null }
  | { kind: "every"; hours: number; time?: null };

export type BackupDestinationKind = "folder" | "s3";

/** One place copies are sent. A secret is never returned: `hasSecret` says whether one is saved. Only the fields of its `kind` are set. */
export interface BackupDestination {
  id: string;
  name: string;
  kind: BackupDestinationKind;
  enabled: boolean;
  /** The copy is encrypted with the passphrase first. Always on for `s3`. */
  encrypt: boolean;
  /** `folder`: the full path the copies are written to, such as a mounted share. */
  path: string | null;
  /** `s3`: the server's address, the bucket, a folder inside it, and the key that signs requests. */
  endpoint: string | null;
  region: string | null;
  bucket: string | null;
  prefix: string | null;
  /** Put the bucket in the path (`host/bucket`) instead of the host (`bucket.host`). Right for MinIO, Backblaze B2 and most others. */
  pathStyle: boolean;
  accessKey: string | null;
  hasSecret: boolean;
}

/** What is sent to add or change a destination. `secret` is the S3 secret key; leave it blank to keep the one saved. */
export interface BackupDestinationInput {
  name: string;
  kind: BackupDestinationKind;
  enabled: boolean;
  encrypt: boolean;
  path?: string | null;
  endpoint?: string | null;
  region?: string | null;
  bucket?: string | null;
  prefix?: string | null;
  pathStyle?: boolean;
  accessKey?: string | null;
  secret?: string | null;
}

export interface BackupScheduleSettings {
  enabled: boolean;
  frequency: BackupFrequency;
  /** How many copies to keep at each destination, this installation's newest. */
  keep: number;
  /** A passphrase is saved. It is never returned. */
  hasPassphrase: boolean;
  minPassphraseLength: number;
}

/** What is sent to change the schedule. `passphrase` is only taken when given. */
export interface BackupScheduleInput {
  enabled: boolean;
  frequency: BackupFrequency;
  keep: number;
  passphrase?: string | null;
}

/** What became of one destination in a run. A result that is `ok` can still carry an `error`: the copy was stored but older ones couldn't be removed. */
export interface BackupDestinationResult {
  destinationId: string;
  name: string;
  ok: boolean;
  file: string | null;
  bytes: number;
  removed: number;
  error: string | null;
}

export interface BackupRun {
  id: string;
  startedAt: string;
  finishedAt: string;
  trigger: "scheduled" | "manual";
  /** The size of the zip, before any encryption. */
  bytes: number;
  results: BackupDestinationResult[];
  /** Set when the run stopped before it reached the destinations. */
  error: string | null;
  ok: boolean;
}

export interface BackupStatus {
  running: boolean;
  runningSince: string | null;
  nextDue: string | null;
  lastRun: BackupRun | null;
  lastSuccessAt: string | null;
  timeZone: string;
}

export interface BackupScheduleState {
  settings: BackupScheduleSettings;
  destinations: BackupDestination[];
  status: BackupStatus;
  /** The last runs, newest first. */
  runs: BackupRun[];
}

/** A copy held at a destination. `mine` is one this installation made, so the only kind its retention removes. */
export interface BackupFile {
  name: string;
  bytes: number;
  modifiedAt: string | null;
  madeAt: string | null;
  encrypted: boolean;
  mine: boolean;
}

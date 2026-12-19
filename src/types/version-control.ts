/**
 * Version control for the project data: tags, tag types, views, start screens and the rest are written out as
 * text files in a git repository inside the gateway, so they can be compared, branched and merged.
 *
 * Wire format of the Version Control module, `/api/v1/modules/io.scadex.versioning`. Must match the module's `VersioningDtos`.
 * Every path is relative to the project folder and uses forward slashes.
 */

/** Which part of the project a file belongs to. */
export type VcArea =
  | "views"
  | "tags"
  | "types"
  | "start-screens"
  | "reports"
  | "dashboards"
  | "event-streams"
  | "alarm-pipelines"
  | "modes"
  | "other";

export type VcChangeStatus = "added" | "modified" | "deleted" | "renamed" | "conflicted";

/**
 * Why a file is in conflict. "Us" is the branch you are on, "them" the one being merged in (for a revert or
 * cherry-pick, us is where it lands).
 */
export type VcConflictKind = "both-modified" | "both-added" | "deleted-by-us" | "deleted-by-them" | "both-deleted";

export interface VcChange {
  path: string;
  area: VcArea;
  /** What a person calls it: a tag's path, a view's name. */
  label: string;
  status: VcChangeStatus;
  /** The earlier path, for a rename. */
  oldPath?: string;
  /** Set when status is "conflicted". */
  conflict?: VcConflictKind;
}

export interface VcRef {
  name: string;
  kind: "head" | "branch" | "remote" | "tag";
}

export interface VcCommit {
  sha: string;
  shortSha: string;
  subject: string;
  body: string;
  author: string;
  email: string;
  /** ISO 8601. */
  date: string;
  parents: string[];
  /** Branches and tags that point at this commit. Only filled in on the log. */
  refs: VcRef[];
}

/** A merge, revert or cherry-pick that stopped with conflicts and is waiting to be finished or abandoned. */
export interface VcOperation {
  kind: "merge" | "revert" | "cherry-pick";
  /** For a merge, the branch coming in; for the others, the commit's short id and subject. */
  label: string;
  /** The message the finished commit will carry. */
  message: string;
}

export interface VcRemote {
  name: string;
  /** Never contains a password or token. */
  url: string;
  username: string | null;
  hasToken: boolean;
}

export interface VcUpstream {
  /** For example "origin/main". */
  name: string;
  ahead: number;
  behind: number;
}

export interface VcStatus {
  /** False until version control is started on this gateway. Every other field is then empty. */
  initialised: boolean;
  /** Null when detached. */
  branch: string | null;
  detached: boolean;
  head: VcCommit | null;
  /** Set while a merge, revert or cherry-pick waits for conflicts to be resolved. */
  operation: VcOperation | null;
  /** Live project data against the last commit, conflicts left out. */
  changes: VcChange[];
  /** Files that need a decision before the operation can finish. */
  conflicts: VcChange[];
  upstream: VcUpstream | null;
  remote: VcRemote | null;
}

/** What it took to bring the live data in line with the files after git changed them. */
export interface VcApplyResult {
  created: number;
  updated: number;
  deleted: number;
  /** Items that could not be applied. The files hold them; the live data does not. */
  errors: { path: string; message: string }[];
}

export interface VcActionResult {
  status: VcStatus;
  /** Present when files changed under the live data. */
  apply: VcApplyResult | null;
  /** A line for a toast, when git said something worth showing. */
  message?: string;
  /** How a merge ended. */
  outcome?: "up-to-date" | "fast-forward" | "merged" | "squashed" | "conflicts";
}

export interface VcBranch {
  name: string;
  current: boolean;
  /** True for a branch that only exists on the remote, such as "origin/main". */
  remote: boolean;
  sha: string;
  shortSha: string;
  subject: string;
  /** ISO 8601 date of the tip. */
  date: string;
  author: string;
  /** The branch it follows on the remote. */
  upstream: string | null;
  ahead: number;
  behind: number;
  /** Whether everything on it is already in the current branch. */
  merged: boolean;
}

export interface VcFileDiff {
  path: string;
  area: VcArea;
  label: string;
  status: VcChangeStatus;
  oldPath?: string;
  /** The file's text before, null when it did not exist. */
  before: string | null;
  /** The file's text after, null when it no longer exists. */
  after: string | null;
  /** Unified diff text, as git prints it. */
  patch: string;
}

export interface VcCommitDetail {
  commit: VcCommit;
  /** Files the commit changed, against its first parent. */
  changes: VcChange[];
}

/** One file in conflict, with the three versions git has of it. */
export interface VcConflictFile {
  path: string;
  area: VcArea;
  label: string;
  kind: VcConflictKind;
  /** The common ancestor; null when both sides added the file. */
  base: string | null;
  /** Our side; null when we deleted the file. */
  ours: string | null;
  /** Their side; null when they deleted the file. */
  theirs: string | null;
  /** The file as git left it, with <<<<<<< ======= >>>>>>> markers around the parts that disagree. Empty when it was deleted. */
  merged: string;
  /** What to call each side: a branch name, or a commit. */
  oursLabel: string;
  theirsLabel: string;
}

export type VcResolution =
  /** Keep our version (or our deletion). */
  | "ours"
  /** Take their version (or their deletion). */
  | "theirs"
  /** Use `content`, which the person assembled. */
  | "content";

export type VcMergeMode = "auto" | "no-ff" | "ff-only" | "squash";

export interface VcRemoteInput {
  url: string;
  username?: string;
  /** Replaces the stored token when present; an empty string removes it. */
  token?: string;
}

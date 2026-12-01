export type GitOperationState = "none" | "merge" | "rebase" | "cherry-pick" | "revert";

export interface GitFileChange {
  path: string;
  origPath?: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  conflicted: boolean;
}

export interface GitBranch {
  name: string;
  fullRef: string;
  current: boolean;
  remote: boolean;
  upstream?: string;
  track?: string;
  sha: string;
  subject: string;
}

export interface GitCommit {
  sha: string;
  shortSha: string;
  author: string;
  relativeDate: string;
  refs: string[];
  subject: string;
}

export interface GitStash {
  ref: string;
  relativeDate: string;
  message: string;
}

export interface GitSnapshot {
  isRepo: boolean;
  repoRoot: string | null;
  branch: string;
  detached: boolean;
  headSha: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
  operation: GitOperationState;
  files: GitFileChange[];
  branches: GitBranch[];
  commits: GitCommit[];
  stashes: GitStash[];
}

export interface DiffLine {
  kind: "meta" | "hunk" | "add" | "del" | "context";
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface GitDiffView {
  title: string;
  subtitle?: string;
  kind: "staged" | "unstaged" | "untracked" | "commit" | "stash";
  path?: string;
  ref?: string;
  raw: string;
  lines: DiffLine[];
  loading?: boolean;
  error?: string | null;
}

export interface GitNotice {
  tone: "info" | "success" | "error";
  text: string;
}

export interface ProjectGitState {
  loading: boolean;
  busyAction: string | null;
  snapshot: GitSnapshot | null;
  error: string | null;
  notice: GitNotice | null;
  diff: GitDiffView | null;
  lastUpdatedAt: number | null;
}

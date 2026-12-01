import { signal } from "nsh";
import * as gitRemote from "../git/remote";
import { parseUnifiedDiff } from "../git/parser";
import type {
  GitBranch,
  GitDiffView,
  GitFileChange,
  GitOperationState,
  GitStash,
  ProjectGitState,
} from "../git/types";
import type { Machine, Project } from "./types";
import { machineById, projectById } from "./workspace";

const DEFAULT_GIT_STATE: ProjectGitState = {
  loading: false,
  busyAction: null,
  snapshot: null,
  error: null,
  notice: null,
  diff: null,
  lastUpdatedAt: null,
};

const gitByProjectSignal = signal<Record<string, ProjectGitState>>({});
const refreshSeqByProject = new Map<string, number>();

export function gitStateForProject(projectId: string | null | undefined): ProjectGitState {
  if (!projectId) return DEFAULT_GIT_STATE;
  return gitByProjectSignal()[projectId] ?? DEFAULT_GIT_STATE;
}

function patchProjectGit(
  projectId: string,
  updater: (prev: ProjectGitState) => ProjectGitState,
) {
  gitByProjectSignal.update((map) => ({
    ...map,
    [projectId]: updater(map[projectId] ?? DEFAULT_GIT_STATE),
  }));
}

function resolveProjectTarget(
  projectId: string,
): { project: Project; machine: Machine } | null {
  const project = projectById(projectId);
  if (!project) return null;
  const machine = machineById(project.machineId);
  if (!machine) return null;
  return { project, machine };
}

export function clearGitNotice(projectId: string) {
  patchProjectGit(projectId, (prev) => ({
    ...prev,
    error: null,
    notice: null,
  }));
}

export function closeProjectDiff(projectId: string) {
  patchProjectGit(projectId, (prev) => ({ ...prev, diff: null }));
}

export async function refreshProjectGit(projectId: string): Promise<void> {
  const target = resolveProjectTarget(projectId);
  if (!target) return;

  const seq = (refreshSeqByProject.get(projectId) ?? 0) + 1;
  refreshSeqByProject.set(projectId, seq);

  patchProjectGit(projectId, (prev) => ({
    ...prev,
    loading: true,
    error: null,
  }));

  try {
    const snapshot = await gitRemote.fetchGitSnapshot(
      target.machine,
      target.project.folderPath,
    );
    if (refreshSeqByProject.get(projectId) !== seq) return;
    patchProjectGit(projectId, (prev) => ({
      ...prev,
      loading: false,
      snapshot,
      error: null,
      lastUpdatedAt: Date.now(),
    }));
  } catch (err) {
    if (refreshSeqByProject.get(projectId) !== seq) return;
    const message = err instanceof Error ? err.message : String(err);
    patchProjectGit(projectId, (prev) => ({
      ...prev,
      loading: false,
      error: message,
    }));
  }
}

async function runGitMutation(
  projectId: string,
  busyLabel: string,
  successText: string,
  fn: (machine: Machine, folderPath: string, current: ProjectGitState) => Promise<void>,
  opts?: { clearDiff?: boolean },
): Promise<boolean> {
  const target = resolveProjectTarget(projectId);
  if (!target) return false;

  const current = gitStateForProject(projectId);
  if (current.busyAction) return false;

  patchProjectGit(projectId, (prev) => ({
    ...prev,
    busyAction: busyLabel,
    notice: null,
    error: null,
  }));

  try {
    await fn(target.machine, target.project.folderPath, current);
    patchProjectGit(projectId, (prev) => ({
      ...prev,
      busyAction: null,
      notice: { tone: "success", text: successText },
      diff: opts?.clearDiff ? null : prev.diff,
    }));
    await refreshProjectGit(projectId);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    patchProjectGit(projectId, (prev) => ({
      ...prev,
      busyAction: null,
      notice: { tone: "error", text: message },
    }));
    // Refresh status on conflict/partial changes (e.g. failed merge or rebase).
    await refreshProjectGit(projectId);
    return false;
  }
}

async function loadDiffView(
  projectId: string,
  initial: Omit<GitDiffView, "raw" | "lines" | "loading" | "error">,
  loader: (machine: Machine, folderPath: string) => Promise<string>,
) {
  const target = resolveProjectTarget(projectId);
  if (!target) return;

  patchProjectGit(projectId, (prev) => ({
    ...prev,
    diff: {
      ...initial,
      raw: "",
      lines: [],
      loading: true,
      error: null,
    },
  }));

  try {
    const raw = await loader(target.machine, target.project.folderPath);
    const lines = parseUnifiedDiff(raw);
    patchProjectGit(projectId, (prev) => {
      if (
        prev.diff?.title !== initial.title ||
        prev.diff?.kind !== initial.kind ||
        prev.diff?.ref !== initial.ref
      ) {
        return prev;
      }
      return {
        ...prev,
        diff: {
          ...initial,
          raw,
          lines,
          loading: false,
          error: null,
        },
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    patchProjectGit(projectId, (prev) => {
      if (
        prev.diff?.title !== initial.title ||
        prev.diff?.kind !== initial.kind
      ) {
        return prev;
      }
      return {
        ...prev,
        diff: {
          ...initial,
          raw: "",
          lines: [],
          loading: false,
          error: message,
        },
      };
    });
  }
}

export async function openFileDiff(
  projectId: string,
  file: GitFileChange,
  staged: boolean,
): Promise<void> {
  const kind = staged ? "staged" : file.untracked ? "untracked" : "unstaged";
  const subtitle = staged ? "Staged diff" : file.untracked ? "New untracked file" : "Working tree diff";
  await loadDiffView(
    projectId,
    { title: file.path, subtitle, kind, path: file.path },
    (machine, folderPath) => gitRemote.fetchFileDiff(machine, folderPath, file, staged),
  );
}

export async function openCommitDiff(
  projectId: string,
  sha: string,
  subject: string,
): Promise<void> {
  await loadDiffView(
    projectId,
    { title: sha.slice(0, 7), subtitle: subject, kind: "commit", ref: sha },
    (machine, folderPath) => gitRemote.fetchCommitDiff(machine, folderPath, sha),
  );
}

export async function openStashDiff(
  projectId: string,
  stash: GitStash,
): Promise<void> {
  await loadDiffView(
    projectId,
    { title: stash.ref, subtitle: stash.message, kind: "stash", ref: stash.ref },
    (machine, folderPath) => gitRemote.fetchStashDiff(machine, folderPath, stash.ref),
  );
}

export function stageFilesAction(projectId: string, paths: readonly string[]): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Staging files...",
    paths.length === 1 ? `Staged ${paths[0]}` : `Staged ${paths.length} files`,
    (machine, folderPath) => gitRemote.stagePaths(machine, folderPath, paths),
    { clearDiff: true },
  );
}

export function stageAllAction(projectId: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Staging all changes...",
    "Staged all changes",
    (machine, folderPath) => gitRemote.stageAll(machine, folderPath),
    { clearDiff: true },
  );
}

export function unstageFilesAction(projectId: string, paths: readonly string[]): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Unstaging files...",
    paths.length === 1 ? `Unstaged ${paths[0]}` : `Unstaged ${paths.length} files`,
    (machine, folderPath, current) =>
      gitRemote.unstagePaths(
        machine,
        folderPath,
        paths,
        Boolean(current.snapshot?.headSha),
      ),
    { clearDiff: true },
  );
}

export function unstageAllAction(projectId: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Unstaging all changes...",
    "Unstaged all changes",
    (machine, folderPath, current) =>
      gitRemote.unstageAll(machine, folderPath, Boolean(current.snapshot?.headSha)),
    { clearDiff: true },
  );
}

export function discardFileAction(projectId: string, file: GitFileChange): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Discarding ${file.path}...`,
    `Discarded ${file.path}`,
    (machine, folderPath) => gitRemote.discardFile(machine, folderPath, file),
    { clearDiff: true },
  );
}

export function discardAllAction(projectId: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Discarding all changes...",
    "Discarded all working tree changes",
    (machine, folderPath) => gitRemote.discardAllChanges(machine, folderPath),
    { clearDiff: true },
  );
}

export function commitAction(
  projectId: string,
  message: string,
  opts?: { amend?: boolean; stageAllFirst?: boolean },
): Promise<boolean> {
  return runGitMutation(
    projectId,
    opts?.amend ? "Amending commit..." : "Committing changes...",
    opts?.amend ? "Amended previous commit" : "Created commit",
    (machine, folderPath) =>
      gitRemote.commitChanges(machine, folderPath, message, opts),
    { clearDiff: true },
  );
}

export function fetchAction(projectId: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Fetching remotes...",
    "Fetched remotes",
    (machine, folderPath) => gitRemote.gitFetch(machine, folderPath),
  );
}

export function pullAction(projectId: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Pulling changes...",
    "Pulled latest changes",
    (machine, folderPath) => gitRemote.gitPull(machine, folderPath),
  );
}

export function pushAction(
  projectId: string,
  opts?: { setUpstreamBranch?: string | null; forceWithLease?: boolean },
): Promise<boolean> {
  const label = opts?.forceWithLease
    ? "Force pushing (--force-with-lease)..."
    : opts?.setUpstreamBranch
      ? `Publishing ${opts.setUpstreamBranch}...`
      : "Pushing commits...";
  const done = opts?.setUpstreamBranch
    ? `Published branch ${opts.setUpstreamBranch} to origin`
    : "Pushed commits";
  return runGitMutation(
    projectId,
    label,
    done,
    (machine, folderPath) => gitRemote.gitPush(machine, folderPath, opts),
  );
}

export function checkoutBranchAction(
  projectId: string,
  branch: Pick<GitBranch, "name" | "remote">,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Checking out ${branch.name}...`,
    `Switched to ${branch.name}`,
    (machine, folderPath) => gitRemote.checkoutBranch(machine, folderPath, branch),
    { clearDiff: true },
  );
}

export function createBranchAction(
  projectId: string,
  branchName: string,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Creating branch ${branchName}...`,
    `Created and switched to ${branchName}`,
    (machine, folderPath) => gitRemote.createAndCheckoutBranch(machine, folderPath, branchName),
    { clearDiff: true },
  );
}

export function deleteBranchAction(
  projectId: string,
  branchName: string,
  force = false,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Deleting ${branchName}...`,
    `Deleted branch ${branchName}`,
    (machine, folderPath) => gitRemote.deleteBranch(machine, folderPath, branchName, force),
  );
}

export function mergeBranchAction(
  projectId: string,
  branchName: string,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Merging ${branchName}...`,
    `Merged ${branchName}`,
    (machine, folderPath) => gitRemote.mergeBranch(machine, folderPath, branchName),
    { clearDiff: true },
  );
}

export function rebaseBranchAction(
  projectId: string,
  branchName: string,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Rebasing onto ${branchName}...`,
    `Rebased onto ${branchName}`,
    (machine, folderPath) => gitRemote.rebaseBranch(machine, folderPath, branchName),
    { clearDiff: true },
  );
}

export function continueOperationAction(
  projectId: string,
  operation: Exclude<GitOperationState, "none">,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Continuing ${operation}...`,
    `Completed ${operation}`,
    (machine, folderPath) => gitRemote.continueGitOperation(machine, folderPath, operation),
    { clearDiff: true },
  );
}

export function abortOperationAction(
  projectId: string,
  operation: Exclude<GitOperationState, "none">,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Aborting ${operation}...`,
    `Aborted ${operation}`,
    (machine, folderPath) => gitRemote.abortGitOperation(machine, folderPath, operation),
    { clearDiff: true },
  );
}

export function resolveConflictAction(
  projectId: string,
  filePath: string,
  side: "ours" | "theirs",
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Accepting ${side} for ${filePath}...`,
    `Resolved ${filePath} using ${side}`,
    (machine, folderPath) => gitRemote.resolveConflict(machine, folderPath, filePath, side),
    { clearDiff: true },
  );
}

export function createStashAction(
  projectId: string,
  message?: string,
  includeUntracked = true,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Creating stash...",
    "Saved changes to stash",
    (machine, folderPath) =>
      gitRemote.createStash(machine, folderPath, message, includeUntracked),
    { clearDiff: true },
  );
}

export function applyStashAction(
  projectId: string,
  stashRef: string,
  pop = false,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `${pop ? "Popping" : "Applying"} ${stashRef}...`,
    `${pop ? "Popped" : "Applied"} ${stashRef}`,
    (machine, folderPath) => gitRemote.applyStash(machine, folderPath, stashRef, pop),
    { clearDiff: true },
  );
}

export function dropStashAction(
  projectId: string,
  stashRef: string,
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Dropping ${stashRef}...`,
    `Dropped ${stashRef}`,
    (machine, folderPath) => gitRemote.dropStash(machine, folderPath, stashRef),
    { clearDiff: true },
  );
}

export function cherryPickAction(projectId: string, sha: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Cherry-picking ${sha.slice(0, 7)}...`,
    `Cherry-picked ${sha.slice(0, 7)}`,
    (machine, folderPath) => gitRemote.cherryPickCommit(machine, folderPath, sha),
    { clearDiff: true },
  );
}

export function revertCommitAction(projectId: string, sha: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Reverting ${sha.slice(0, 7)}...`,
    `Reverted ${sha.slice(0, 7)}`,
    (machine, folderPath) => gitRemote.revertCommit(machine, folderPath, sha),
    { clearDiff: true },
  );
}

export function resetToCommitAction(
  projectId: string,
  sha: string,
  mode: "soft" | "mixed" | "hard",
): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Resetting (--${mode})...`,
    `Reset HEAD (${mode}) to ${sha.slice(0, 7)}`,
    (machine, folderPath) => gitRemote.resetToCommit(machine, folderPath, sha, mode),
    { clearDiff: true },
  );
}

export function checkoutCommitAction(projectId: string, sha: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    `Checking out ${sha.slice(0, 7)}...`,
    `Checked out detached ${sha.slice(0, 7)}`,
    (machine, folderPath) => gitRemote.checkoutCommit(machine, folderPath, sha),
    { clearDiff: true },
  );
}

export function initRepoAction(projectId: string): Promise<boolean> {
  return runGitMutation(
    projectId,
    "Initializing Git repo...",
    "Initialized Git repository",
    (machine, folderPath) => gitRemote.initGitRepo(machine, folderPath),
    { clearDiff: true },
  );
}

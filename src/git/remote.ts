import {
  escapePosixSingle,
  escapePowershellSingle,
  type RemoteShell,
  type SshConnectOptions,
} from "../ssh/args";
import { type RemoteCommandResult, runRemoteCommand } from "../ssh/client";
import type { Machine } from "../store/types";
import { GIT_MARKER, parseGitSnapshot } from "./parser";
import type { GitBranch, GitFileChange, GitOperationState, GitSnapshot } from "./types";

function machineExecOptions(machine: Machine): SshConnectOptions {
  return {
    host: machine.host.trim(),
    user: machine.user?.trim() ? machine.user.trim() : null,
    port: machine.port ?? null,
    identityFile: machine.identityFile?.trim() ? machine.identityFile.trim() : null,
    remoteShell: machine.remoteShell ?? "posix",
    extraArgs: machine.extraArgs ?? null,
  };
}

export function validateGitRef(ref: string, label = "Git ref"): string {
  const trimmed = ref.trim();
  if (!trimmed) {
    throw new Error(`${label} cannot be empty.`);
  }
  if (trimmed.startsWith("-")) {
    throw new Error(`${label} cannot start with '-'.`);
  }
  if (/[\s\0]/.test(trimmed) || trimmed.includes("..")) {
    throw new Error(`${label} contains invalid characters.`);
  }
  if (!/^[A-Za-z0-9._/@+:-]+$/.test(trimmed)) {
    throw new Error(`${label} contains unsupported characters.`);
  }
  return trimmed;
}

export function validateStashRef(ref: string): string {
  const trimmed = ref.trim();
  if (!/^stash@\{\d+\}$/.test(trimmed)) {
    throw new Error(`Invalid stash reference "${ref}".`);
  }
  return trimmed;
}

export function validateGitPath(filePath: string): string {
  const trimmed = filePath.trim();
  if (!trimmed || /[\0\r\n]/.test(trimmed)) {
    throw new Error("Invalid file path.");
  }
  return trimmed;
}

export function quoteGitArg(arg: string, shell: RemoteShell): string {
  if (/[\0\r\n]/.test(arg)) {
    throw new Error("Git argument contains invalid control characters.");
  }
  if (shell === "posix") {
    return `'${escapePosixSingle(arg)}'`;
  }
  if (shell === "powershell") {
    return `'${escapePowershellSingle(arg)}'`;
  }
  if (arg.includes('"') || arg.includes("%")) {
    throw new Error("Windows cmd target does not allow '\"' or '%' in Git arguments.");
  }
  return `\\"${arg}\\"`;
}

export function buildGitInvocation(
  shell: RemoteShell,
  gitArgs: readonly string[],
): string {
  const quoted = gitArgs.map((arg) => quoteGitArg(arg, shell)).join(" ");
  return `git -c core.quotePath=false ${quoted}`;
}

export function buildRemoteGitShellCommand(
  folder: string,
  shell: RemoteShell,
  innerCommand: string,
): string {
  if (/[\0\r\n]/.test(folder)) {
    throw new Error("Project folder path contains invalid control characters.");
  }
  const cleanFolder = folder.trim();
  if (!cleanFolder) {
    throw new Error("Project folder cannot be empty.");
  }

  if (shell === "posix") {
    let cdTarget: string;
    if (cleanFolder === "~") {
      cdTarget = "~";
    } else if (cleanFolder.startsWith("~/")) {
      cdTarget = `~/'${escapePosixSingle(cleanFolder.slice(2))}'`;
    } else {
      cdTarget = `-- '${escapePosixSingle(cleanFolder)}'`;
    }
    return `cd ${cdTarget} && ${innerCommand}`;
  }

  if (shell === "powershell") {
    const escapedFolder = escapePowershellSingle(cleanFolder);
    return `powershell -NoProfile -Command "Set-Location -LiteralPath '${escapedFolder}'; ${innerCommand}"`;
  }

  if (cleanFolder.includes('"')) {
    throw new Error("Windows cmd folder path cannot contain double quotes.");
  }
  return `cmd /c "cd /d \\"${cleanFolder}\\" && ${innerCommand}"`;
}

export function buildSnapshotCommand(folder: string, shell: RemoteShell): string {
  if (shell === "posix") {
    const script = [
      `top=$(git rev-parse --show-toplevel 2>/dev/null) || { printf '${GIT_MARKER}:TOPLEVEL\\n'; exit 0; }`,
      `printf '${GIT_MARKER}:TOPLEVEL\\n%s\\n' "$top"`,
      `printf '${GIT_MARKER}:STATUS\\n'`,
      `git -c core.quotePath=false status --porcelain=v2 --branch -uall 2>/dev/null || true`,
      `printf '${GIT_MARKER}:STATE\\n'`,
      `gdir=$(git rev-parse --git-dir 2>/dev/null)`,
      `if [ -f "$gdir/MERGE_HEAD" ]; then echo merge; elif [ -d "$gdir/rebase-merge" ] || [ -d "$gdir/rebase-apply" ]; then echo rebase; elif [ -f "$gdir/CHERRY_PICK_HEAD" ]; then echo cherry-pick; elif [ -f "$gdir/REVERT_HEAD" ]; then echo revert; else echo none; fi`,
      `printf '${GIT_MARKER}:BRANCHES\\n'`,
      `git for-each-ref --sort=-HEAD --format='%(HEAD)|%(refname:short)|%(refname)|%(upstream:short)|%(upstream:track)|%(objectname:short)|%(subject)' refs/heads refs/remotes 2>/dev/null || true`,
      `printf '${GIT_MARKER}:LOG\\n'`,
      `git log -n 25 --format='%H%x1f%h%x1f%an%x1f%ar%x1f%D%x1f%s' 2>/dev/null || true`,
      `printf '${GIT_MARKER}:STASH\\n'`,
      `git stash list --format='%gd%x1f%ar%x1f%gs' 2>/dev/null || true`,
    ].join("; ");
    return buildRemoteGitShellCommand(folder, shell, script);
  }

  if (shell === "powershell") {
    const script = [
      `$top = git rev-parse --show-toplevel 2>$null`,
      `if (-not $top) { Write-Output '${GIT_MARKER}:TOPLEVEL'; exit 0 }`,
      `Write-Output '${GIT_MARKER}:TOPLEVEL'; Write-Output $top`,
      `Write-Output '${GIT_MARKER}:STATUS'; git -c core.quotePath=false status --porcelain=v2 --branch -uall 2>$null`,
      `$gd = git rev-parse --git-dir 2>$null`,
      `Write-Output '${GIT_MARKER}:STATE'`,
      `if (Test-Path (Join-Path $gd 'MERGE_HEAD')) { Write-Output 'merge' } elseif ((Test-Path (Join-Path $gd 'rebase-merge')) -or (Test-Path (Join-Path $gd 'rebase-apply'))) { Write-Output 'rebase' } elseif (Test-Path (Join-Path $gd 'CHERRY_PICK_HEAD')) { Write-Output 'cherry-pick' } elseif (Test-Path (Join-Path $gd 'REVERT_HEAD')) { Write-Output 'revert' } else { Write-Output 'none' }`,
      `Write-Output '${GIT_MARKER}:BRANCHES'; git for-each-ref --sort=-HEAD --format='%(HEAD)|%(refname:short)|%(refname)|%(upstream:short)|%(upstream:track)|%(objectname:short)|%(subject)' refs/heads refs/remotes 2>$null`,
      `Write-Output '${GIT_MARKER}:LOG'; git log -n 25 --format='%H%x1f%h%x1f%an%x1f%ar%x1f%D%x1f%s' 2>$null`,
      `Write-Output '${GIT_MARKER}:STASH'; git stash list --format='%gd%x1f%ar%x1f%gs' 2>$null`,
    ].join("; ");
    return buildRemoteGitShellCommand(folder, shell, script);
  }

  const script = [
    `(git rev-parse --show-toplevel >nul 2>&1 || (echo ${GIT_MARKER}:TOPLEVEL& exit /b 0))`,
    `echo ${GIT_MARKER}:TOPLEVEL`,
    `git rev-parse --show-toplevel`,
    `echo ${GIT_MARKER}:STATUS`,
    `git -c core.quotePath=false status --porcelain=v2 --branch -uall`,
    `echo ${GIT_MARKER}:STATE`,
    `echo none`,
    `echo ${GIT_MARKER}:BRANCHES`,
    `git for-each-ref --sort=-HEAD --format=^%(HEAD)^|^%(refname:short)^|^%(refname)^|^%(upstream:short)^|^%(upstream:track)^|^%(objectname:short)^|^%(subject) refs/heads refs/remotes`,
    `echo ${GIT_MARKER}:LOG`,
    `git log -n 25 --format=^%H^%x1f^%h^%x1f^%an^%x1f^%ar^%x1f^%D^%x1f^%s`,
    `echo ${GIT_MARKER}:STASH`,
    `git stash list --format=^%gd^%x1f^%ar^%x1f^%gs`,
  ].join(" & ");
  return buildRemoteGitShellCommand(folder, shell, script);
}

function summarizeFailure(result: RemoteCommandResult, action: string): string {
  const errText = result.stderr.trim() || result.stdout.trim();
  if (errText) {
    const lines = errText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const tail = lines.slice(-3).join(" | ");
    return tail.length > 260 ? `${tail.slice(0, 257)}...` : tail;
  }
  return `${action} failed (exit code ${result.code}).`;
}

async function execGit(
  machine: Machine,
  folderPath: string,
  gitArgs: readonly string[],
  actionLabel: string,
  allowedCodes: readonly number[] = [0],
): Promise<RemoteCommandResult> {
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  const inner = buildGitInvocation(shell, gitArgs);
  const remoteCmd = buildRemoteGitShellCommand(folderPath, shell, inner);
  const res = await runRemoteCommand(machineExecOptions(machine), remoteCmd);
  if (!allowedCodes.includes(res.code)) {
    throw new Error(summarizeFailure(res, actionLabel));
  }
  return res;
}

async function execShell(
  machine: Machine,
  folderPath: string,
  innerCommand: string,
  actionLabel: string,
): Promise<RemoteCommandResult> {
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  const remoteCmd = buildRemoteGitShellCommand(folderPath, shell, innerCommand);
  const res = await runRemoteCommand(machineExecOptions(machine), remoteCmd);
  if (res.code !== 0) {
    throw new Error(summarizeFailure(res, actionLabel));
  }
  return res;
}

/** Fetches repository status, branches, recent commits, and stashes in one SSH call. */
export async function fetchGitSnapshot(
  machine: Machine,
  folderPath: string,
): Promise<GitSnapshot> {
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  const remoteCmd = buildSnapshotCommand(folderPath, shell);
  const res = await runRemoteCommand(machineExecOptions(machine), remoteCmd);

  if (res.code !== 0 && !res.stdout.includes(GIT_MARKER)) {
    throw new Error(summarizeFailure(res, "SSH git status"));
  }
  return parseGitSnapshot(res.stdout);
}

export async function fetchFileDiff(
  machine: Machine,
  folderPath: string,
  file: GitFileChange,
  staged: boolean,
): Promise<string> {
  const cleanPath = validateGitPath(file.path);
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  if (!staged && file.untracked) {
    const nullDev = shell === "posix" ? "/dev/null" : "NUL";
    const res = await execGit(
      machine,
      folderPath,
      ["diff", "--no-index", "--", nullDev, cleanPath],
      "Untracked file diff",
      [0, 1],
    );
    return res.stdout;
  }

  const args = staged
    ? ["diff", "--cached", "--", cleanPath]
    : ["diff", "--", cleanPath];
  const res = await execGit(machine, folderPath, args, "File diff");
  return res.stdout;
}

export async function fetchCommitDiff(
  machine: Machine,
  folderPath: string,
  sha: string,
): Promise<string> {
  const cleanSha = validateGitRef(sha, "Commit SHA");
  const res = await execGit(
    machine,
    folderPath,
    ["show", "--stat", "--patch", cleanSha],
    "Commit diff",
  );
  return res.stdout;
}

export async function fetchStashDiff(
  machine: Machine,
  folderPath: string,
  stashRef: string,
): Promise<string> {
  const cleanRef = validateStashRef(stashRef);
  const res = await execGit(
    machine,
    folderPath,
    ["stash", "show", "-p", "--include-untracked", cleanRef],
    "Stash diff",
  );
  return res.stdout;
}

export async function stagePaths(
  machine: Machine,
  folderPath: string,
  paths: readonly string[],
): Promise<void> {
  if (paths.length === 0) return;
  const clean = paths.map(validateGitPath);
  await execGit(machine, folderPath, ["add", "--", ...clean], "Stage files");
}

export async function stageAll(machine: Machine, folderPath: string): Promise<void> {
  await execGit(machine, folderPath, ["add", "-A"], "Stage all changes");
}

export async function unstagePaths(
  machine: Machine,
  folderPath: string,
  paths: readonly string[],
  hasHead: boolean,
): Promise<void> {
  if (paths.length === 0) return;
  const clean = paths.map(validateGitPath);
  const args = hasHead
    ? ["reset", "-q", "HEAD", "--", ...clean]
    : ["rm", "--cached", "-q", "--", ...clean];
  await execGit(machine, folderPath, args, "Unstage files");
}

export async function unstageAll(
  machine: Machine,
  folderPath: string,
  hasHead: boolean,
): Promise<void> {
  const args = hasHead ? ["reset", "-q", "HEAD"] : ["rm", "-r", "--cached", "-q", "."];
  await execGit(machine, folderPath, args, "Unstage all changes");
}

export async function discardFile(
  machine: Machine,
  folderPath: string,
  file: GitFileChange,
): Promise<void> {
  const cleanPath = validateGitPath(file.path);
  const args = file.untracked
    ? ["clean", "-fd", "--", cleanPath]
    : ["checkout", "--", cleanPath];
  await execGit(machine, folderPath, args, `Discard ${cleanPath}`);
}

export async function discardAllChanges(
  machine: Machine,
  folderPath: string,
): Promise<void> {
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  const checkoutCmd = buildGitInvocation(shell, ["checkout", "--", "."]);
  const cleanCmd = buildGitInvocation(shell, ["clean", "-fd"]);
  const sep = shell === "posix" ? " && " : shell === "powershell" ? "; if ($LASTEXITCODE -eq 0) { " : " && ";
  const suffix = shell === "powershell" ? " }" : "";
  await execShell(machine, folderPath, `${checkoutCmd}${sep}${cleanCmd}${suffix}`, "Discard all changes");
}

export function buildCommitArgs(
  message: string,
  opts?: { amend?: boolean },
): string[] {
  const trimmed = message.trim();
  if (!trimmed) {
    throw new Error("Commit message cannot be empty.");
  }

  const paragraphs = trimmed
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const args = ["commit"];
  if (opts?.amend) {
    args.push("--amend");
  }
  for (const part of paragraphs) {
    args.push("-m", part);
  }
  return args;
}

export async function commitChanges(
  machine: Machine,
  folderPath: string,
  message: string,
  opts?: { amend?: boolean; stageAllFirst?: boolean },
): Promise<void> {
  const commitArgs = buildCommitArgs(message, { amend: opts?.amend });
  if (opts?.stageAllFirst) {
    await stageAll(machine, folderPath);
  }
  await execGit(machine, folderPath, commitArgs, "Commit");
}

export async function gitFetch(machine: Machine, folderPath: string): Promise<void> {
  await execGit(machine, folderPath, ["fetch", "--all", "--prune"], "Fetch");
}

export async function gitPull(machine: Machine, folderPath: string): Promise<void> {
  await execGit(machine, folderPath, ["pull"], "Pull");
}

export async function gitPush(
  machine: Machine,
  folderPath: string,
  opts?: { setUpstreamBranch?: string | null; forceWithLease?: boolean },
): Promise<void> {
  const args = ["push"];
  if (opts?.forceWithLease) {
    args.push("--force-with-lease");
  }
  if (opts?.setUpstreamBranch) {
    const branch = validateGitRef(opts.setUpstreamBranch, "Branch name");
    args.push("-u", "origin", branch);
  }
  await execGit(machine, folderPath, args, "Push");
}

export async function checkoutBranch(
  machine: Machine,
  folderPath: string,
  branch: Pick<GitBranch, "name" | "remote">,
): Promise<void> {
  const cleanName = validateGitRef(branch.name, "Branch name");
  const args = branch.remote
    ? ["checkout", "--track", cleanName]
    : ["checkout", cleanName];
  await execGit(machine, folderPath, args, `Checkout ${cleanName}`);
}

export async function createAndCheckoutBranch(
  machine: Machine,
  folderPath: string,
  branchName: string,
): Promise<void> {
  const cleanName = validateGitRef(branchName, "Branch name");
  await execGit(machine, folderPath, ["checkout", "-b", cleanName], `Create branch ${cleanName}`);
}

export async function deleteBranch(
  machine: Machine,
  folderPath: string,
  branchName: string,
  force = false,
): Promise<void> {
  const cleanName = validateGitRef(branchName, "Branch name");
  await execGit(
    machine,
    folderPath,
    ["branch", force ? "-D" : "-d", cleanName],
    `Delete branch ${cleanName}`,
  );
}

export async function mergeBranch(
  machine: Machine,
  folderPath: string,
  branchName: string,
): Promise<void> {
  const cleanName = validateGitRef(branchName, "Branch name");
  await execGit(machine, folderPath, ["merge", cleanName], `Merge ${cleanName}`);
}

export async function rebaseBranch(
  machine: Machine,
  folderPath: string,
  branchName: string,
): Promise<void> {
  const cleanName = validateGitRef(branchName, "Branch name");
  await execGit(machine, folderPath, ["rebase", cleanName], `Rebase onto ${cleanName}`);
}

export async function continueGitOperation(
  machine: Machine,
  folderPath: string,
  operation: Exclude<GitOperationState, "none">,
): Promise<void> {
  await execGit(
    machine,
    folderPath,
    ["-c", "core.editor=true", operation, "--continue"],
    `Continue ${operation}`,
  );
}

export async function abortGitOperation(
  machine: Machine,
  folderPath: string,
  operation: Exclude<GitOperationState, "none">,
): Promise<void> {
  await execGit(machine, folderPath, [operation, "--abort"], `Abort ${operation}`);
}

export async function resolveConflict(
  machine: Machine,
  folderPath: string,
  filePath: string,
  side: "ours" | "theirs",
): Promise<void> {
  const cleanPath = validateGitPath(filePath);
  await execGit(
    machine,
    folderPath,
    ["checkout", side === "ours" ? "--ours" : "--theirs", "--", cleanPath],
    `Accept ${side}`,
  );
  await stagePaths(machine, folderPath, [cleanPath]);
}

export async function createStash(
  machine: Machine,
  folderPath: string,
  message?: string,
  includeUntracked = true,
): Promise<void> {
  const args = ["stash", "push"];
  if (includeUntracked) {
    args.push("-u");
  }
  const cleanMsg = message?.trim();
  if (cleanMsg) {
    args.push("-m", cleanMsg);
  }
  await execGit(machine, folderPath, args, "Stash changes");
}

export async function applyStash(
  machine: Machine,
  folderPath: string,
  stashRef: string,
  pop = false,
): Promise<void> {
  const cleanRef = validateStashRef(stashRef);
  await execGit(
    machine,
    folderPath,
    ["stash", pop ? "pop" : "apply", cleanRef],
    pop ? `Pop ${cleanRef}` : `Apply ${cleanRef}`,
  );
}

export async function dropStash(
  machine: Machine,
  folderPath: string,
  stashRef: string,
): Promise<void> {
  const cleanRef = validateStashRef(stashRef);
  await execGit(machine, folderPath, ["stash", "drop", cleanRef], `Drop ${cleanRef}`);
}

export async function cherryPickCommit(
  machine: Machine,
  folderPath: string,
  sha: string,
): Promise<void> {
  const cleanSha = validateGitRef(sha, "Commit SHA");
  await execGit(
    machine,
    folderPath,
    ["-c", "core.editor=true", "cherry-pick", cleanSha],
    `Cherry-pick ${cleanSha.slice(0, 7)}`,
  );
}

export async function revertCommit(
  machine: Machine,
  folderPath: string,
  sha: string,
): Promise<void> {
  const cleanSha = validateGitRef(sha, "Commit SHA");
  await execGit(
    machine,
    folderPath,
    ["-c", "core.editor=true", "revert", "--no-edit", cleanSha],
    `Revert ${cleanSha.slice(0, 7)}`,
  );
}

export async function resetToCommit(
  machine: Machine,
  folderPath: string,
  sha: string,
  mode: "soft" | "mixed" | "hard",
): Promise<void> {
  const cleanSha = validateGitRef(sha, "Commit SHA");
  await execGit(
    machine,
    folderPath,
    ["reset", `--${mode}`, cleanSha],
    `Reset --${mode} to ${cleanSha.slice(0, 7)}`,
  );
}

export async function checkoutCommit(
  machine: Machine,
  folderPath: string,
  sha: string,
): Promise<void> {
  const cleanSha = validateGitRef(sha, "Commit SHA");
  await execGit(
    machine,
    folderPath,
    ["checkout", "--detach", cleanSha],
    `Checkout ${cleanSha.slice(0, 7)}`,
  );
}

export async function initGitRepo(machine: Machine, folderPath: string): Promise<void> {
  await execGit(machine, folderPath, ["init"], "Initialize Git repository");
}

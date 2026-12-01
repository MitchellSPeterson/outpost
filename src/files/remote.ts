import {
  escapePosixSingle,
  escapePowershellSingle,
  type RemoteShell,
  type SshConnectOptions,
} from "../ssh/args";
import { type RemoteCommandResult, runRemoteCommand } from "../ssh/client";
import type { Machine } from "../store/types";
import {
  FILE_META_PREFIX,
  parseDirectoryListing,
  parseRemoteFileContent,
} from "./parser";
import type { FileTreeEntry } from "./types";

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

/** Validates and normalizes a project-relative path, rejecting traversal or absolute roots. */
export function validateRelativePath(relPath: string, allowEmpty = false): string {
  if (/[\0\r\n]/.test(relPath)) {
    throw new Error("Path contains invalid control characters.");
  }
  const normalized = relPath.trim().replace(/\\/g, "/").replace(/\/+$/, "");
  if (!normalized) {
    if (allowEmpty) return "";
    throw new Error("Path cannot be empty.");
  }
  if (normalized.startsWith("/") || /^[A-Za-z]:/.test(normalized)) {
    throw new Error("Path must be relative to the project folder.");
  }
  const segments = normalized.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new Error("Path cannot contain empty, '.', or '..' segments.");
    }
  }
  return segments.join("/");
}

/** Joins a project base folder and validated relative subdirectory for the target shell. */
export function joinRemoteFolder(
  baseFolder: string,
  relDir: string,
  shell: RemoteShell,
): string {
  if (/[\0\r\n]/.test(baseFolder)) {
    throw new Error("Project folder path contains invalid control characters.");
  }
  const cleanBase = baseFolder.trim();
  if (!cleanBase) {
    throw new Error("Project folder cannot be empty.");
  }
  const cleanRel = validateRelativePath(relDir, true);
  if (!cleanRel) return cleanBase;

  if (shell === "posix") {
    const trimmedBase = cleanBase === "/" ? "" : cleanBase.replace(/\/+$/, "");
    return `${trimmedBase}/${cleanRel}`;
  }

  const trimmedBase = cleanBase.replace(/[\\/]+$/, "");
  const winRel = cleanRel.replace(/\//g, "\\");
  return `${trimmedBase}\\${winRel}`;
}

function buildShellCdAndRun(
  targetFolder: string,
  shell: RemoteShell,
  innerCommand: string,
): string {
  if (shell === "posix") {
    let cdTarget: string;
    if (targetFolder === "~") {
      cdTarget = "~";
    } else if (targetFolder.startsWith("~/")) {
      cdTarget = `~/'${escapePosixSingle(targetFolder.slice(2))}'`;
    } else {
      cdTarget = `-- '${escapePosixSingle(targetFolder)}'`;
    }
    return `cd ${cdTarget} && ${innerCommand}`;
  }

  if (shell === "powershell") {
    const escapedFolder = escapePowershellSingle(targetFolder);
    return `powershell -NoProfile -Command "Set-Location -LiteralPath '${escapedFolder}'; ${innerCommand}"`;
  }

  if (targetFolder.includes('"')) {
    throw new Error("Windows cmd folder path cannot contain double quotes.");
  }
  return `cmd /c "cd /d \\"${targetFolder}\\" && ${innerCommand}"`;
}

/** Builds a remote shell command listing directories and files inside `projectFolder`/`relDir`. */
export function buildListDirCommand(
  projectFolder: string,
  relDir: string,
  shell: RemoteShell,
): string {
  const targetDir = joinRemoteFolder(projectFolder, relDir, shell);

  if (shell === "posix") {
    const script =
      `sh -c 'for e in .* *; do [ "$e" = "." ] || [ "$e" = ".." ] && continue; [ -e "$e" ] || [ -L "$e" ] || continue; if [ -d "$e" ]; then printf "d\\t%s\\n" "$e"; else printf "f\\t%s\\n" "$e"; fi; done'`;
    return buildShellCdAndRun(targetDir, shell, script);
  }

  if (shell === "powershell") {
    const script =
      `$t = ''; Get-ChildItem -Force | ForEach-Object { $t = if ($_.PSIsContainer) { 'd' } else { 'f' }; Write-Output ($t + [char]9 + $_.Name) }`;
    return buildShellCdAndRun(targetDir, shell, script);
  }

  const script =
    `(for /f \\"delims=\\" %i in ('dir /b /a:d 2^>nul') do @echo d\t%i) & (for /f \\"delims=\\" %i in ('dir /b /a:-d 2^>nul') do @echo f\t%i)`;
  return buildShellCdAndRun(targetDir, shell, script);
}

/** Builds a remote shell command reading up to 256 KiB of `relFilePath` with a byte-size metadata header. */
export function buildReadFileCommand(
  projectFolder: string,
  relFilePath: string,
  shell: RemoteShell,
): string {
  const cleanRel = validateRelativePath(relFilePath, false);
  if (/[\0\r\n]/.test(projectFolder)) {
    throw new Error("Project folder path contains invalid control characters.");
  }
  const cleanFolder = projectFolder.trim();
  if (!cleanFolder) {
    throw new Error("Project folder cannot be empty.");
  }

  if (shell === "posix") {
    const escapedFile = escapePosixSingle(cleanRel);
    const script =
      `f='${escapedFile}' && [ -f "$f" ] && sz=$(wc -c < "$f" 2>/dev/null || echo 0) && printf '${FILE_META_PREFIX}%s\\n' "$sz" && dd if="$f" bs=4096 count=64 2>/dev/null`;
    return buildShellCdAndRun(cleanFolder, shell, script);
  }

  if (shell === "powershell") {
    const winRel = escapePowershellSingle(cleanRel.replace(/\//g, "\\"));
    const script =
      `$fi = Get-Item -LiteralPath '${winRel}'; Write-Output ('${FILE_META_PREFIX}' + $fi.Length); $b = [System.IO.File]::ReadAllBytes($fi.FullName); $n = [Math]::Min($b.Length, 262144); [Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($b, 0, $n))`;
    return buildShellCdAndRun(cleanFolder, shell, script);
  }

  const winRel = cleanRel.replace(/\//g, "\\");
  if (winRel.includes('"') || winRel.includes("%")) {
    throw new Error("Windows cmd file path cannot contain '\"' or '%'.");
  }
  return buildShellCdAndRun(cleanFolder, shell, `type \\"${winRel}\\"`);
}

function summarizeRemoteError(res: RemoteCommandResult, action: string): string {
  const detail = res.stderr.trim() || res.stdout.trim();
  if (detail) {
    const lines = detail
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const tail = lines.slice(-3).join(" | ");
    return tail.length > 240 ? `${tail.slice(0, 237)}...` : tail;
  }
  return `${action} failed (exit code ${res.code}).`;
}

/** Lists one remote directory relative to `projectFolder` over non-interactive SSH. */
export async function listRemoteDirectory(
  machine: Machine,
  projectFolder: string,
  relDir: string,
): Promise<FileTreeEntry[]> {
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  const cleanRel = validateRelativePath(relDir, true);
  const remoteCmd = buildListDirCommand(projectFolder, cleanRel, shell);
  const res = await runRemoteCommand(machineExecOptions(machine), remoteCmd);
  if (res.code !== 0) {
    throw new Error(summarizeRemoteError(res, "List directory"));
  }
  return parseDirectoryListing(res.stdout, cleanRel);
}

/** Reads up to 256 KiB of a remote file relative to `projectFolder` over non-interactive SSH. */
export async function readRemoteFile(
  machine: Machine,
  projectFolder: string,
  relFilePath: string,
): Promise<{ content: string; sizeBytes: number; truncated: boolean; binary: boolean }> {
  const shell: RemoteShell = machine.remoteShell ?? "posix";
  const cleanRel = validateRelativePath(relFilePath, false);
  const remoteCmd = buildReadFileCommand(projectFolder, cleanRel, shell);
  const res = await runRemoteCommand(machineExecOptions(machine), remoteCmd);
  if (res.code !== 0) {
    throw new Error(summarizeRemoteError(res, `Read ${cleanRel}`));
  }
  const fileName = cleanRel.split("/").pop() ?? cleanRel;
  return parseRemoteFileContent(res.stdout, fileName);
}

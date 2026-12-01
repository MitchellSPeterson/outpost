export type RemoteShell = "posix" | "powershell" | "cmd";

export interface SshConnectOptions {
  host: string;
  user?: string | null;
  port?: number | null;
  identityFile?: string | null;
  folder?: string | null;
  remoteShell?: RemoteShell | null;
  extraArgs?: string[] | null;
  cols?: number | null;
  rows?: number | null;
  verbose?: boolean | null;
}

export interface SshExitEvent {
  code?: number | null;
  message: string;
}

export type SshLaunchMode = "embedded" | "console";

function validateToken(value: string, label: string, allowAt: boolean): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`${label} cannot be empty.`);
  }
  if (trimmed.startsWith("-")) {
    throw new Error(`${label} cannot start with '-'.`);
  }
  if (/[\s\0]/.test(trimmed)) {
    throw new Error(`${label} cannot contain whitespace.`);
  }
  if (!allowAt && trimmed.includes("@")) {
    throw new Error(`${label} cannot contain '@'.`);
  }
  return trimmed;
}

function splitHostTarget(rawHost: string): { inlineUser: string | null; bareHost: string } {
  const trimmed = rawHost.trim();
  if (!trimmed) {
    throw new Error("Host cannot be empty.");
  }
  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex !== -1) {
    if (atIndex === 0) {
      throw new Error("Host cannot start with '@' (missing username before '@').");
    }
    if (atIndex === trimmed.length - 1) {
      throw new Error("Host cannot end with '@' (missing hostname after '@').");
    }
    const inlineUser = validateToken(trimmed.slice(0, atIndex), "SSH user", true);
    const bareHost = validateToken(trimmed.slice(atIndex + 1), "Host", false);
    return { inlineUser, bareHost };
  }

  return {
    inlineUser: null,
    bareHost: validateToken(trimmed, "Host", false),
  };
}

export function escapePosixSingle(value: string): string {
  return value.replace(/'/g, "'\"'\"'");
}

export function escapePowershellSingle(value: string): string {
  return value.replace(/'/g, "''");
}

function clampDim(value: number | null | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function buildRemoteFolderCommand(
  folder: string | null,
  shell: RemoteShell,
  mode: SshLaunchMode,
  cols: number,
  rows: number,
): string | null {
  if (folder !== null && /[\0\r\n]/.test(folder)) {
    throw new Error("Folder path contains invalid control characters.");
  }

  if (!folder) {
    return null;
  }

  if (shell === "posix") {
    const ptyInit =
      mode === "embedded"
        ? `stty cols ${cols} rows ${rows} 2>/dev/null || true; export TERM=xterm-256color; `
        : "";

    const escapedDisplay = escapePosixSingle(folder);
    let cdTarget: string;
    if (folder === "~") {
      cdTarget = "~";
    } else if (folder.startsWith("~/")) {
      cdTarget = `~/'${escapePosixSingle(folder.slice(2))}'`;
    } else {
      cdTarget = `-- '${escapePosixSingle(folder)}'`;
    }

    return `${ptyInit}cd ${cdTarget} || printf '\\r\\n[outpost] Could not open folder %s, starting in home directory\\r\\n' '${escapedDisplay}'; exec "\${SHELL:-/bin/sh}" -l`;
  }

  if (shell === "powershell") {
    const escaped = escapePowershellSingle(folder);
    return `powershell -NoExit -Command "if (Test-Path -LiteralPath '${escaped}') { Set-Location -LiteralPath '${escaped}' } else { Write-Host '[outpost] Folder not found: ${escaped}' }"`;
  }

  if (folder.includes('"')) {
    throw new Error("Windows cmd folder path cannot contain double quotes.");
  }
  return `cmd /k "cd /d \\"${folder}\\" || echo [outpost] Folder not found"`;
}

function buildConnectionArgs(options: SshConnectOptions): {
  args: string[];
  destination: string;
} {
  const { inlineUser, bareHost } = splitHostTarget(options.host);
  const explicitRaw = options.user?.trim() ?? "";
  const explicitUser = explicitRaw ? validateToken(explicitRaw, "SSH user", true) : null;
  const effectiveUser = explicitUser ?? inlineUser;
  const destination = effectiveUser ? `${effectiveUser}@${bareHost}` : bareHost;

  const args: string[] = [];
  if (options.port !== null && options.port !== undefined) {
    if (!Number.isInteger(options.port) || options.port < 1 || options.port > 65535) {
      throw new Error("SSH port must be between 1 and 65535.");
    }
    args.push("-p", String(options.port));
  }

  const identity = options.identityFile?.trim();
  if (identity) {
    if (identity.includes("\0")) {
      throw new Error("Identity file path contains NUL byte.");
    }
    args.push("-i", identity);
  }

  if (options.extraArgs) {
    for (const raw of options.extraArgs) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (trimmed.includes("\0")) {
        throw new Error("Extra SSH argument contains NUL byte.");
      }
      args.push(trimmed);
    }
  }

  return { args, destination };
}

/**
 * Builds OpenSSH CLI arguments for `options`.
 * In `"embedded"` mode, `-tt` forces remote PTY allocation over `process.spawn` pipes.
 * In `"console"` mode, `-t` is passed only when launching into a saved folder command.
 */
export function buildSshArgs(
  options: SshConnectOptions,
  mode: SshLaunchMode = "embedded",
): string[] {
  const conn = buildConnectionArgs(options);

  const cleanFolder = options.folder?.trim() || null;
  const shell: RemoteShell = options.remoteShell ?? "posix";
  const cols = clampDim(options.cols, 120, 20, 500);
  const rows = clampDim(options.rows, 32, 5, 200);
  const remoteCommand = buildRemoteFolderCommand(cleanFolder, shell, mode, cols, rows);

  const args: string[] = [];
  if (mode === "embedded") {
    args.push("-tt");
  } else if (remoteCommand !== null) {
    args.push("-t");
  }
  if (options.verbose) {
    args.push("-v");
  }

  args.push(...conn.args, "--", conn.destination);
  if (remoteCommand !== null) {
    args.push(remoteCommand);
  }
  return args;
}

/**
 * Builds non-interactive OpenSSH CLI arguments for running a single remote command
 * (used for remote Git status, diffs, and actions).
 */
export function buildSshExecArgs(
  options: SshConnectOptions,
  remoteCommand: string,
): string[] {
  if (!remoteCommand.trim()) {
    throw new Error("Remote command cannot be empty.");
  }
  const conn = buildConnectionArgs(options);
  return [
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    ...conn.args,
    "--",
    conn.destination,
    remoteCommand,
  ];
}

/**
 * Builds persistent OpenSSH worker arguments running an interactive non-PTY `sh`
 * session so multiple remote commands reuse a single authenticated connection.
 */
export function buildSshPoolArgs(options: SshConnectOptions): string[] {
  const conn = buildConnectionArgs(options);
  return [
    "-T",
    "-o",
    "BatchMode=yes",
    "-o",
    "ConnectTimeout=10",
    "-o",
    "ServerAliveInterval=30",
    "-o",
    "ServerAliveCountMax=3",
    ...conn.args,
    "--",
    conn.destination,
    "sh",
  ];
}

function quotePreviewArg(arg: string): string {
  if (arg && !/[\s"'$\\]/.test(arg)) {
    return arg;
  }
  return `'${escapePosixSingle(arg)}'`;
}

/** Formats a readable command preview string for display and clipboard copy. */
export function formatCommandPreview(binary: string, args: readonly string[]): string {
  return [binary, ...args].map(quotePreviewArg).join(" ");
}

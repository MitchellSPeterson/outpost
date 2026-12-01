import process, { type ChildProcess } from "process";
import {
  buildSshArgs,
  buildSshExecArgs,
  formatCommandPreview,
  type SshConnectOptions,
  type SshExitEvent,
  type SshLaunchMode,
} from "./args";
import {
  closeSshPool,
  isSshPoolingAvailable,
  runPooledCommand,
} from "./pool";

export { closeSshPool };

export interface RemoteCommandResult {
  code: number;
  stdout: string;
  stderr: string;
  commandPreview: string;
}

let detectedBinaryCache: string | null = null;

export interface SshSessionHandle {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  close(): void;
  readonly alive: boolean;
  readonly commandPreview: string;
}

/** Detects whether `ssh` (or `ssh.exe` on Windows PATH) can be executed. */
export async function detectSshBinary(): Promise<string | null> {
  const candidates =
    process.platform === "windows" ? ["ssh", "ssh.exe"] : ["ssh"];

  for (const candidate of candidates) {
    try {
      await Promise.resolve(process.run(candidate, ["-V"], { timeoutMs: 4000 }));
      detectedBinaryCache = candidate;
      return candidate;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code && code !== "ENOENT" && code !== "ERR_ACCESS_DENIED") {
        detectedBinaryCache = candidate;
        return candidate;
      }
    }
  }
  return null;
}

function getSshCommand(): string {
  if (detectedBinaryCache) return detectedBinaryCache;
  return "ssh";
}

export function buildSshPreview(
  options: SshConnectOptions,
  mode: SshLaunchMode = "embedded",
): string {
  const args = buildSshArgs(options, mode);
  return formatCommandPreview(getSshCommand(), args);
}

/** Executes a single non-interactive remote command via OpenSSH `BatchMode=yes`. */
export async function runRemoteCommand(
  options: SshConnectOptions,
  remoteCommand: string,
  timeoutMs = 20000,
): Promise<RemoteCommandResult> {
  const sshCmd = getSshCommand();
  const args = buildSshExecArgs(options, remoteCommand);
  const commandPreview = formatCommandPreview(sshCmd, args);

  if ((options.remoteShell ?? "posix") === "posix" && isSshPoolingAvailable()) {
    try {
      return await runPooledCommand(sshCmd, options, remoteCommand, timeoutMs, args);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("timed out")) {
        throw err;
      }
      // Fall back to one-shot `process.run` only if the worker could not launch or dropped repeatedly.
    }
  }

  const res = await Promise.resolve(process.run(sshCmd, args, { timeoutMs }));
  return {
    code: res.code ?? (res.signal ? 1 : 0),
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
    commandPreview,
  };
}

const MAX_STDERR_LINES = 6;
const ANSI_CSI_PATTERN = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

function stripAnsiAndCr(text: string): string {
  return text.replace(ANSI_CSI_PATTERN, "").replace(/\r/g, "");
}

function appendStderrLines(lines: string[], chunk: string) {
  const cleaned = stripAnsiAndCr(chunk);
  for (const rawLine of cleaned.split("\n")) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    lines.push(trimmed);
    if (lines.length > MAX_STDERR_LINES) {
      lines.shift();
    }
  }
}

async function resolveSpawnedChild(
  spawnResult: ChildProcess | PromiseLike<ChildProcess> | undefined,
): Promise<ChildProcess | undefined> {
  if (
    spawnResult &&
    typeof (spawnResult as PromiseLike<ChildProcess>).then === "function"
  ) {
    return await spawnResult;
  }
  return spawnResult as ChildProcess | undefined;
}

/**
 * Starts an embedded SSH session using `process.spawn` with `ssh -tt` and
 * streams stdout/stderr chunks into Native Shell's `<Terminal>` component.
 */
export async function connectEmbeddedSsh(
  options: SshConnectOptions,
  onData: (data: string) => void,
  onExit: (event: SshExitEvent) => void,
): Promise<SshSessionHandle> {
  const sshCmd = getSshCommand();
  const args = buildSshArgs(options, "embedded");
  const commandPreview = formatCommandPreview(sshCmd, args);

  // Resolve synchronously when `process.spawn` returns a ChildProcess directly so
  // output/exit listeners attach before NSH's deliver task drops early chunks.
  const spawnResult = process.spawn(sshCmd, args, { stdin: "pipe" }) as
    | ChildProcess
    | PromiseLike<ChildProcess>
    | undefined;
  const child = await resolveSpawnedChild(spawnResult);

  let isAlive = true;
  const stderrLines: string[] = [];

  child?.on?.("stdout", (chunk: string) => {
    onData(chunk);
  });

  child?.on?.("stderr", (chunk: string) => {
    appendStderrLines(stderrLines, chunk);
    onData(chunk.replace(/\r?\n/g, "\r\n"));
  });

  child?.on?.("exit", (result) => {
    isAlive = false;
    let message: string;
    if (result.error) {
      message = result.error;
    } else if (result.code === 0) {
      message = "SSH session closed normally.";
    } else if (result.signal) {
      message = `SSH session terminated by signal ${result.signal}.`;
    } else if (stderrLines.length > 0) {
      const detail = stderrLines.slice(-2).join(" | ");
      const clipped = detail.length > 240 ? `${detail.slice(0, 237)}...` : detail;
      message = `SSH exited with code ${result.code ?? "unknown"}: ${clipped}`;
    } else {
      message = `SSH exited with code ${result.code ?? "unknown"} (no error output). Try Debug (-v) or Open in Console.`;
    }
    onExit({ code: result.code ?? null, message });
  });

  return {
    get alive() {
      return isAlive;
    },
    get commandPreview() {
      return commandPreview;
    },
    write(data: string) {
      if (!isAlive) return;
      child?.write?.(data);
    },
    resize(_cols: number, _rows: number) {
      // Initial dimensions are passed via `stty` in embedded mode; use Open in Console for live resize.
    },
    close() {
      if (!isAlive) return;
      isAlive = false;
      try {
        child?.end?.();
      } catch {
        // Ignore already-closed stdin.
      }
      try {
        child?.kill?.();
      } catch {
        // Ignore already-exited child.
      }
    },
  };
}

/**
 * Opens an interactive native console window (Windows Terminal `wt` with fallback
 * to `cmd.exe /d /c start /wait`) running `ssh` directly for password/MFA prompts or full-screen TUIs.
 */
export async function openInExternalConsole(
  options: SshConnectOptions,
  title: string,
): Promise<void> {
  const sshCmd = getSshCommand();
  const args = buildSshArgs(options, "console");

  if (process.platform === "windows") {
    try {
      await resolveSpawnedChild(
        process.spawn("wt", ["-w", "0", "new-tab", "--title", title, sshCmd, ...args]) as
          | ChildProcess
          | PromiseLike<ChildProcess>
          | undefined,
      );
      return;
    } catch {
      // `wt` may be absent or fail via WindowsApps App Execution Alias; fall back to cmd.exe.
    }

    const safeTitle = title.replace(/"/g, "") || "Outpost";
    await resolveSpawnedChild(
      process.spawn("cmd.exe", ["/d", "/c", "start", "/wait", safeTitle, sshCmd, ...args]) as
        | ChildProcess
        | PromiseLike<ChildProcess>
        | undefined,
    );
    return;
  }

  throw new Error("External console pop-out is available on Windows.");
}

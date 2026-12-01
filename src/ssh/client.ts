import process, { type ChildProcess } from "process";
import {
  buildSshArgs,
  formatCommandPreview,
  type SshConnectOptions,
  type SshExitEvent,
  type SshLaunchMode,
} from "./args";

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

  const child = (await Promise.resolve(
    process.spawn(sshCmd, args, { stdin: "pipe" }),
  )) as ChildProcess | undefined;

  let isAlive = true;

  child?.on?.("stdout", (chunk: string) => {
    onData(chunk);
  });

  child?.on?.("stderr", (chunk: string) => {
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
    } else {
      message = `SSH session exited with code ${result.code ?? "unknown"}.`;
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
 * to `cmd.exe /d /c start`) running `ssh` directly for password/MFA prompts or full-screen TUIs.
 */
export async function openInExternalConsole(
  options: SshConnectOptions,
  title: string,
): Promise<void> {
  const sshCmd = getSshCommand();
  const args = buildSshArgs(options, "console");

  if (process.platform === "windows") {
    try {
      await Promise.resolve(
        process.spawn("wt", ["-w", "0", "new-tab", "--title", title, sshCmd, ...args]),
      );
      return;
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code && code !== "ENOENT") {
        throw err;
      }
    }

    await Promise.resolve(
      process.spawn("cmd.exe", ["/d", "/c", "start", title, sshCmd, ...args]),
    );
    return;
  }

  throw new Error("External console pop-out is available on Windows.");
}

import { host } from "nsh";
import process, { type ChildProcess } from "process";
import { buildSshPoolArgs, formatCommandPreview, type SshConnectOptions } from "./args";

export interface PoolSpawnedChild {
  on?(event: "stdout" | "stderr", handler: (chunk: string) => void): unknown;
  on?(
    event: "exit",
    handler: (result: {
      code?: number | null;
      signal?: string | null;
      error?: string | null;
    }) => void,
  ): unknown;
  write?(text: string): void;
  end?(): void;
  kill?(): void;
}

export type PoolSpawnFn = (
  command: string,
  args: string[],
  options: { stdin: "pipe" },
) => PoolSpawnedChild;

export interface PooledExecResult {
  code: number;
  stdout: string;
  stderr: string;
  commandPreview: string;
}

interface QueuedCommand {
  command: string;
  commandPreview: string;
  timeoutMs: number;
  retried: boolean;
  resolve: (result: PooledExecResult) => void;
  reject: (err: Error) => void;
}

interface ParsedStreamFrame {
  content: string;
  exitCode: number;
  afterEndIndex: number;
}

function parseFramedOutput(buffer: string, token: string): ParsedStreamFrame | null {
  const startMarker = `___OP_S_${token}___`;
  const startLineIdx = buffer.indexOf(startMarker);
  if (startLineIdx === -1) return null;

  let contentStart = startLineIdx + startMarker.length;
  if (buffer[contentStart] === "\r") contentStart++;
  if (buffer[contentStart] === "\n") {
    contentStart++;
  } else {
    return null;
  }

  const endSearch = `\n___OP_E_${token}___:`;
  let endMarkerLineStart = buffer.indexOf(endSearch, contentStart);
  let contentEnd = endMarkerLineStart;

  // Handle CRLF line endings cleanly if a remote proxy inserts \r\n.
  const crlfEndSearch = `\r\n___OP_E_${token}___:`;
  const crlfIdx = buffer.indexOf(crlfEndSearch, contentStart);
  if (crlfIdx !== -1 && (endMarkerLineStart === -1 || crlfIdx < endMarkerLineStart)) {
    endMarkerLineStart = crlfIdx + 1;
    contentEnd = crlfIdx;
  }

  if (endMarkerLineStart === -1) return null;

  const afterColon = endMarkerLineStart + `\n___OP_E_${token}___:`.length;
  const lineEnd = buffer.indexOf("\n", afterColon);
  if (lineEnd === -1) return null;

  const rawCode = buffer.slice(afterColon, lineEnd).replace(/\r$/, "").trim();
  const exitCode = Number(rawCode);
  return {
    content: buffer.slice(contentStart, contentEnd),
    exitCode: Number.isFinite(exitCode) ? exitCode : 0,
    afterEndIndex: lineEnd + 1,
  };
}

class PooledSshWorker {
  readonly key: string;
  readonly sshCmd: string;
  readonly sshOptions: SshConnectOptions;
  private readonly spawnFn: PoolSpawnFn;
  private readonly idleTimeoutMs: number;
  private readonly onDispose: (key: string, worker: PooledSshWorker) => void;

  private child: PoolSpawnedChild | null = null;
  private queue: QueuedCommand[] = [];
  private active: QueuedCommand | null = null;
  private activeToken: string | null = null;
  private stdoutBuf = "";
  private stderrBuf = "";
  private completedCount = 0;
  private disposed = false;
  private activeTimer: ReturnType<typeof setTimeout> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private tokenCounter = 0;

  constructor(
    key: string,
    sshCmd: string,
    sshOptions: SshConnectOptions,
    spawnFn: PoolSpawnFn,
    idleTimeoutMs: number,
    onDispose: (key: string, worker: PooledSshWorker) => void,
  ) {
    this.key = key;
    this.sshCmd = sshCmd;
    this.sshOptions = sshOptions;
    this.spawnFn = spawnFn;
    this.idleTimeoutMs = idleTimeoutMs;
    this.onDispose = onDispose;
  }

  enqueue(
    command: string,
    commandPreview: string,
    timeoutMs: number,
    retried: boolean,
  ): Promise<PooledExecResult> {
    return new Promise((resolve, reject) => {
      this.clearIdleTimer();
      this.queue.push({ command, commandPreview, timeoutMs, retried, resolve, reject });
      this.pump();
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.clearActiveTimer();
    this.clearIdleTimer();
    const pending = [
      ...(this.active ? [this.active] : []),
      ...this.queue,
    ];
    this.active = null;
    this.activeToken = null;
    this.queue = [];
    for (const item of pending) {
      item.reject(new Error("SSH pool worker closed."));
    }
    this.killChild();
    this.onDispose(this.key, this);
  }

  private ensureChild(): PoolSpawnedChild {
    if (this.child) return this.child;

    const poolArgs = buildSshPoolArgs(this.sshOptions);
    const spawned = this.spawnFn(this.sshCmd, poolArgs, { stdin: "pipe" });
    if (
      !spawned ||
      typeof (spawned as unknown as { then?: unknown }).then === "function" ||
      typeof spawned.on !== "function" ||
      typeof spawned.write !== "function"
    ) {
      throw new Error("Spawned process does not support synchronous streaming stdio.");
    }
    this.child = spawned;

    spawned.on?.("stdout", (chunk: string) => {
      if (this.disposed) return;
      this.stdoutBuf += chunk;
      this.tryCompleteActive();
    });

    spawned.on?.("stderr", (chunk: string) => {
      if (this.disposed) return;
      this.stderrBuf += chunk;
      this.tryCompleteActive();
    });

    spawned.on?.("exit", (result) => {
      if (this.disposed) return;
      this.handleUnexpectedExit(result);
    });

    return spawned;
  }

  private pump() {
    if (this.disposed || this.active || this.queue.length === 0) {
      if (!this.disposed && !this.active && this.queue.length === 0) {
        this.scheduleIdleClose();
      }
      return;
    }

    let child: PoolSpawnedChild;
    try {
      child = this.ensureChild();
    } catch (err) {
      const next = this.queue.shift()!;
      const errObj = err instanceof Error ? err : new Error(String(err));
      next.reject(errObj);
      this.dispose();
      return;
    }

    const next = this.queue.shift()!;
    this.active = next;
    this.tokenCounter += 1;
    const token = `${Date.now().toString(36)}_${this.tokenCounter}`;
    this.activeToken = token;

    this.clearActiveTimer();
    this.activeTimer = setTimeout(() => {
      if (this.disposed || this.active !== next) return;
      this.active = null;
      this.activeToken = null;
      next.reject(new Error("SSH command timed out."));
      this.dispose();
    }, next.timeoutMs);

    const wrapped = [
      `printf '___OP_S_${token}___\\n'`,
      `printf '___OP_S_${token}___\\n' >&2`,
      `(`,
      next.command,
      `)`,
      `__op_rc=$?`,
      `printf '\\n___OP_E_${token}___:%d\\n' "$__op_rc"`,
      `printf '\\n___OP_E_${token}___:%d\\n' "$__op_rc" >&2`,
      "",
    ].join("\n");

    try {
      child.write?.(wrapped);
    } catch (err) {
      this.clearActiveTimer();
      this.active = null;
      this.activeToken = null;
      next.reject(err instanceof Error ? err : new Error(String(err)));
      this.dispose();
    }
  }

  private tryCompleteActive() {
    if (!this.active || !this.activeToken) return;
    const stdoutFrame = parseFramedOutput(this.stdoutBuf, this.activeToken);
    if (!stdoutFrame) return;
    const stderrFrame = parseFramedOutput(this.stderrBuf, this.activeToken);
    if (!stderrFrame) return;

    const current = this.active;
    this.active = null;
    this.activeToken = null;
    this.clearActiveTimer();

    this.stdoutBuf = this.stdoutBuf.slice(stdoutFrame.afterEndIndex);
    this.stderrBuf = this.stderrBuf.slice(stderrFrame.afterEndIndex);
    this.completedCount += 1;

    current.resolve({
      code: stdoutFrame.exitCode,
      stdout: stdoutFrame.content,
      stderr: stderrFrame.content,
      commandPreview: current.commandPreview,
    });

    this.pump();
  }

  private handleUnexpectedExit(result: {
    code?: number | null;
    signal?: string | null;
    error?: string | null;
  }) {
    this.disposed = true;
    this.clearActiveTimer();
    this.clearIdleTimer();
    this.child = null;
    this.onDispose(this.key, this);

    const remaining: QueuedCommand[] = [];
    const active = this.active;
    this.active = null;
    this.activeToken = null;
    if (active) remaining.push(active);
    remaining.push(...this.queue);
    this.queue = [];

    if (this.completedCount === 0) {
      const code = result.code ?? 255;
      const errMsg = this.stderrBuf.trim() || result.error || "";
      for (const item of remaining) {
        if (result.error && !this.stderrBuf && !this.stdoutBuf) {
          item.reject(new Error(result.error));
        } else {
          item.resolve({
            code,
            stdout: this.stdoutBuf,
            stderr: errMsg,
            commandPreview: item.commandPreview,
          });
        }
      }
      return;
    }

    for (const item of remaining) {
      item.reject(
        new Error(
          result.error ||
            `__OP_POOL_DROP__:${result.code ?? "unknown"}:${result.signal ?? ""}`,
        ),
      );
    }
  }

  private clearActiveTimer() {
    if (this.activeTimer !== null) {
      clearTimeout(this.activeTimer);
      this.activeTimer = null;
    }
  }

  private clearIdleTimer() {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleClose() {
    this.clearIdleTimer();
    if (this.idleTimeoutMs <= 0) return;
    this.idleTimer = setTimeout(() => {
      if (!this.active && this.queue.length === 0) {
        this.dispose();
      }
    }, this.idleTimeoutMs);
  }

  private killChild() {
    const child = this.child;
    this.child = null;
    if (!child) return;
    try {
      child.end?.();
    } catch {
      // Ignore already-closed stdin.
    }
    try {
      child.kill?.();
    } catch {
      // Ignore already-exited child.
    }
  }
}

/** Keeps one persistent non-interactive `ssh ... sh` worker per target host to avoid repeated SSH handshakes. */
export class SshCommandPool {
  private readonly workers = new Map<string, PooledSshWorker>();
  private readonly spawnFn: PoolSpawnFn;
  private readonly idleTimeoutMs: number;

  constructor(spawnFn?: PoolSpawnFn, idleTimeoutMs = 300_000) {
    this.spawnFn =
      spawnFn ??
      ((command, args, options) =>
        process.spawn(command, args, options) as unknown as ChildProcess);
    this.idleTimeoutMs = idleTimeoutMs;
  }

  async run(
    sshCmd: string,
    options: SshConnectOptions,
    remoteCommand: string,
    timeoutMs = 20000,
    execPreviewArgs?: readonly string[],
  ): Promise<PooledExecResult> {
    const commandPreview = execPreviewArgs
      ? formatCommandPreview(sshCmd, execPreviewArgs)
      : formatCommandPreview(sshCmd, [
          ...buildSshPoolArgs(options).slice(0, -1),
          remoteCommand,
        ]);

    const key = JSON.stringify([
      sshCmd,
      options.host.trim(),
      options.user?.trim() ?? "",
      options.port ?? null,
      options.identityFile?.trim() ?? "",
      options.extraArgs ?? [],
    ]);

    return this.executeWithRetry(key, sshCmd, options, remoteCommand, commandPreview, timeoutMs, false);
  }

  closeAll() {
    const active = [...this.workers.values()];
    this.workers.clear();
    for (const worker of active) {
      worker.dispose();
    }
  }

  private async executeWithRetry(
    key: string,
    sshCmd: string,
    options: SshConnectOptions,
    remoteCommand: string,
    commandPreview: string,
    timeoutMs: number,
    retried: boolean,
  ): Promise<PooledExecResult> {
    let worker = this.workers.get(key);
    if (!worker) {
      worker = new PooledSshWorker(
        key,
        sshCmd,
        options,
        this.spawnFn,
        this.idleTimeoutMs,
        (workerKey, disposedWorker) => {
          if (this.workers.get(workerKey) === disposedWorker) {
            this.workers.delete(workerKey);
          }
        },
      );
      this.workers.set(key, worker);
    }

    try {
      return await worker.enqueue(remoteCommand, commandPreview, timeoutMs, retried);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!retried && msg.startsWith("__OP_POOL_DROP__:")) {
        return this.executeWithRetry(
          key,
          sshCmd,
          options,
          remoteCommand,
          commandPreview,
          timeoutMs,
          true,
        );
      }
      if (msg.startsWith("__OP_POOL_DROP__:")) {
        throw new Error("Pooled SSH connection closed unexpectedly.");
      }
      throw err;
    }
  }
}

const defaultPool = new SshCommandPool();

/**
 * Detects whether the real native `process.spawn` runtime should be used for pooling.
 * Tests opt out via `host.params.outpostDisableSshPool` or `OUTPOST_DISABLE_SSH_POOL`.
 */
export function isSshPoolingAvailable(): boolean {
  try {
    if (host?.params?.outpostDisableSshPool === true) return false;
  } catch {
    // Ignore when host params are unavailable in unit tests.
  }
  if (typeof process.spawn !== "function") return false;
  if (typeof process.env !== "object" || process.env === null) return false;
  return process.env.OUTPOST_DISABLE_SSH_POOL !== "1";
}

/** Runs a POSIX shell command through the persistent SSH worker pool. */
export function runPooledCommand(
  sshCmd: string,
  options: SshConnectOptions,
  remoteCommand: string,
  timeoutMs = 20000,
  execPreviewArgs?: readonly string[],
): Promise<PooledExecResult> {
  return defaultPool.run(sshCmd, options, remoteCommand, timeoutMs, execPreviewArgs);
}

/** Closes all persistent SSH workers (called on app shutdown). */
export function closeSshPool() {
  defaultPool.closeAll();
}

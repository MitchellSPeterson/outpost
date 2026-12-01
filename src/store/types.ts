import type { RemoteShell } from "outpost-native";

export type { RemoteShell };

export interface SavedFolder {
  id: string;
  label: string;
  path: string;
  pinned?: boolean;
}

export interface Machine {
  id: string;
  name: string;
  host: string;
  user?: string;
  port?: number;
  identityFile?: string;
  remoteShell?: RemoteShell;
  description?: string;
  extraArgs?: string[];
  savedFolders: SavedFolder[];
}

export interface Project {
  id: string;
  name: string;
  machineId: string;
  folderPath: string;
  folderLabel?: string;
  createdAt: number;
}

export type SessionStatus = "connecting" | "connected" | "exited" | "error";

export interface TerminalSession {
  id: string;
  machineId: string;
  projectId?: string;
  folderPath?: string;
  folderLabel?: string;
  title: string;
  remoteTitle?: string;
  status: SessionStatus;
  exitCode?: number | null;
  errorMessage?: string;
  commandPreview: string;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant" | "system";
  content: string;
  createdAt: number;
  streaming?: boolean;
  error?: string;
}

export type WorkspaceTab = "terminal" | "chat";

export type AppearancePref = "system" | "dark" | "light";

export interface ParsedSshTarget {
  user: string | null;
  host: string;
  target: string;
  source: "explicit" | "inline" | "default";
}

/**
 * Resolves the effective SSH destination from a pre-defined machine's `host`
 * (which may itself be `username@host`) and optional `user` override.
 */
export function parseMachineTarget(
  machine: Pick<Machine, "host" | "user">,
): ParsedSshTarget {
  const rawHost = machine.host.trim();
  const atIndex = rawHost.lastIndexOf("@");

  let inlineUser: string | null = null;
  let bareHost = rawHost;

  if (atIndex > 0 && atIndex < rawHost.length - 1) {
    inlineUser = rawHost.slice(0, atIndex);
    bareHost = rawHost.slice(atIndex + 1);
  }

  const explicitUser = machine.user?.trim() || null;
  if (explicitUser) {
    return {
      user: explicitUser,
      host: bareHost,
      target: `${explicitUser}@${bareHost}`,
      source: "explicit",
    };
  }

  if (inlineUser) {
    return {
      user: inlineUser,
      host: bareHost,
      target: `${inlineUser}@${bareHost}`,
      source: "inline",
    };
  }

  return {
    user: null,
    host: bareHost,
    target: bareHost,
    source: "default",
  };
}

/** Validates a host input that may be either `host` or `username@host`. */
export function validateMachineHostInput(rawHost: string): string | null {
  const trimmed = rawHost.trim();
  if (!trimmed) {
    return "Enter a hostname, SSH alias, or username@host.";
  }
  if (/\s/.test(trimmed)) {
    return "Host cannot contain spaces.";
  }

  const atIndex = trimmed.lastIndexOf("@");
  if (atIndex === 0) {
    return "Add a username before '@' or remove the leading '@'.";
  }
  if (atIndex === trimmed.length - 1) {
    return "Add a hostname after '@'.";
  }

  if (atIndex > 0) {
    const inlineUser = trimmed.slice(0, atIndex);
    const bareHost = trimmed.slice(atIndex + 1);
    if (inlineUser.startsWith("-") || bareHost.startsWith("-")) {
      return "Username and host cannot start with '-'.";
    }
    return null;
  }

  if (trimmed.startsWith("-")) {
    return "Host cannot start with '-'.";
  }
  return null;
}

/** Validates an optional SSH user field. Blank input is valid and clears the override. */
export function validateOptionalUserInput(rawUser: string): string | null {
  const trimmed = rawUser.trim();
  if (!trimmed) return null;
  if (/\s/.test(trimmed)) {
    return "SSH user cannot contain spaces.";
  }
  if (trimmed.startsWith("-")) {
    return "SSH user cannot start with '-'.";
  }
  return null;
}

/** Orders pinned folders first, then alphabetically by label. */
export function sortFolders(folders: readonly SavedFolder[]): SavedFolder[] {
  return [...folders].sort((a, b) => {
    const aPin = Boolean(a.pinned);
    const bPin = Boolean(b.pinned);
    if (aPin !== bPin) return aPin ? -1 : 1;
    return a.label.localeCompare(b.label);
  });
}

export function createId(prefix: string): string {
  const random = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

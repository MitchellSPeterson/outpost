import { batch, setColorScheme, signal } from "nsh";
import type { TerminalRef } from "nsh/base";
import { activeAiProvider } from "../ai/registry";
import type { SshConnectOptions } from "../ssh/args";
import {
  buildSshPreview,
  closeSshPool,
  connectEmbeddedSsh,
  detectSshBinary,
  openInExternalConsole,
  type SshSessionHandle,
} from "../ssh/client";
import type { DiscoveredHost } from "../ssh/config";
import {
  loadInitialWorkspaceState,
  type PersistedWorkspaceState,
  persistWorkspaceState,
} from "./persistence";
import {
  type AppearancePref,
  type ChatMessage,
  createId,
  type Machine,
  parseMachineTarget,
  type Project,
  type SavedFolder,
  type TerminalSession,
  type WorkspaceTab,
} from "./types";

interface LivePtyEntry {
  handle?: SshSessionHandle;
  termRef?: TerminalRef;
  pendingChunks: string[];
  cols: number;
  rows: number;
}

const liveSessions = new Map<string, LivePtyEntry>();
const activeChatControllers = new Map<string, AbortController>();

const readySignal = signal(false);
const machinesSignal = signal<Machine[]>([]);
const machinesLockedSignal = signal(false);
const configSourcePathSignal = signal<string | null>(null);
const projectsSignal = signal<Project[]>([]);
const sessionsSignal = signal<TerminalSession[]>([]);
const activeSessionIdSignal = signal<string | null>(null);
const selectedProjectIdSignal = signal<string | null>(null);
const selectedMachineIdSignal = signal<string | null>(null);
const activeWorkspaceTabSignal = signal<WorkspaceTab>("terminal");
const expandedProjectIdsSignal = signal<string[]>([]);
const expandedMachineIdsSignal = signal<string[]>([]);
const projectsSectionOpenSignal = signal(true);
const machinesSectionOpenSignal = signal(true);
const sidebarOpenSignal = signal(true);
const sidebarWidthSignal = signal(280);
const gitSidebarOpenSignal = signal(true);
const gitSidebarWidthSignal = signal(340);
export type RightSidebarTab = "git" | "files";
const rightSidebarTabSignal = signal<RightSidebarTab>("git");
const activeFileIdSignal = signal<string | null>(null);
const appearanceSignal = signal<AppearancePref>("system");
const sshBinarySignal = signal<string | null>(null);
const commandPaletteOpenSignal = signal(false);
const actionErrorSignal = signal<string | null>(null);
const chatThreadsSignal = signal<Record<string, ChatMessage[]>>({});

export const workspaceReady = () => readySignal();
export const machines = () => machinesSignal();
export const machinesLocked = () => machinesLockedSignal();
export const configSourcePath = () => configSourcePathSignal();
export const projects = () => projectsSignal();
export const sessions = () => sessionsSignal();
export const activeSessionId = () => activeSessionIdSignal();
export const selectedProjectId = () => selectedProjectIdSignal();
export const selectedMachineId = () => selectedMachineIdSignal();
export const activeWorkspaceTab = () => activeWorkspaceTabSignal();
export const expandedProjectIds = () => expandedProjectIdsSignal();
export const expandedMachineIds = () => expandedMachineIdsSignal();
export const projectsSectionOpen = () => projectsSectionOpenSignal();
export const machinesSectionOpen = () => machinesSectionOpenSignal();
export const sidebarOpen = () => sidebarOpenSignal();
export const sidebarWidth = () => sidebarWidthSignal();
export const gitSidebarOpen = () => gitSidebarOpenSignal();
export const gitSidebarWidth = () => gitSidebarWidthSignal();
export const rightSidebarTab = () => rightSidebarTabSignal();
export const activeFileId = () => activeFileIdSignal();
export const appearance = () => appearanceSignal();
export const sshBinaryPath = () => sshBinarySignal();
export const commandPaletteOpen = () => commandPaletteOpenSignal();
export const actionError = () => actionErrorSignal();
export const chatThreads = () => chatThreadsSignal();

export const activeSession = (): TerminalSession | null => {
  const id = activeSessionIdSignal();
  if (!id) return null;
  return sessionsSignal().find((s) => s.id === id) ?? null;
};

export const selectedProject = (): Project | null => {
  const id = selectedProjectIdSignal();
  if (!id) return null;
  return projectsSignal().find((p) => p.id === id) ?? null;
};

export const selectedMachine = (): Machine | null => {
  const id = selectedMachineIdSignal();
  if (!id) return null;
  return machinesSignal().find((m) => m.id === id) ?? null;
};

export const machineById = (id: string | undefined | null): Machine | null => {
  if (!id) return null;
  return machinesSignal().find((m) => m.id === id) ?? null;
};

export const projectById = (id: string | undefined | null): Project | null => {
  if (!id) return null;
  return projectsSignal().find((p) => p.id === id) ?? null;
};

export const sessionsForProject = (projectId: string): TerminalSession[] =>
  sessionsSignal().filter((s) => s.projectId === projectId);

export const messagesForProject = (projectId: string): ChatMessage[] =>
  chatThreadsSignal()[projectId] ?? [];

function snapshotPersisted(): PersistedWorkspaceState {
  return {
    version: 1,
    machines: machinesSignal(),
    projects: projectsSignal(),
    expandedProjectIds: expandedProjectIdsSignal(),
    expandedMachineIds: expandedMachineIdsSignal(),
    projectsSectionOpen: projectsSectionOpenSignal(),
    machinesSectionOpen: machinesSectionOpenSignal(),
    sidebarWidth: sidebarWidthSignal(),
    sidebarOpen: sidebarOpenSignal(),
    gitSidebarOpen: gitSidebarOpenSignal(),
    gitSidebarWidth: gitSidebarWidthSignal(),
    rightSidebarTab: rightSidebarTabSignal(),
    appearance: appearanceSignal(),
  };
}

function saveNow() {
  void persistWorkspaceState(snapshotPersisted(), machinesLockedSignal());
}

export function clearActionError() {
  actionErrorSignal.set(null);
}

export function setCommandPaletteOpen(open: boolean) {
  commandPaletteOpenSignal.set(open);
}

export function toggleSidebar() {
  sidebarOpenSignal.update((open) => !open);
  saveNow();
}

export function setSidebarWidth(width: number) {
  const clamped = Math.max(220, Math.min(420, Math.round(width)));
  sidebarWidthSignal.set(clamped);
  saveNow();
}

export function toggleGitSidebar() {
  gitSidebarOpenSignal.update((open) => !open);
  saveNow();
}

export function setGitSidebarWidth(width: number) {
  const clamped = Math.max(280, Math.min(560, Math.round(width)));
  gitSidebarWidthSignal.set(clamped);
  saveNow();
}

export function setRightSidebarTab(tab: RightSidebarTab) {
  rightSidebarTabSignal.set(tab);
  saveNow();
}

export function openRightSidebarTab(tab: RightSidebarTab) {
  if (!gitSidebarOpenSignal()) {
    batch(() => {
      gitSidebarOpenSignal.set(true);
      rightSidebarTabSignal.set(tab);
    });
  } else if (rightSidebarTabSignal() !== tab) {
    rightSidebarTabSignal.set(tab);
  } else {
    gitSidebarOpenSignal.set(false);
  }
  saveNow();
}

export function setActiveFileId(fileId: string | null) {
  activeFileIdSignal.set(fileId);
}

export function clearActiveFile() {
  activeFileIdSignal.set(null);
}

export function setAppearance(pref: AppearancePref) {
  appearanceSignal.set(pref);
  setColorScheme(pref);
  saveNow();
}

export function setWorkspaceTab(tab: WorkspaceTab) {
  activeWorkspaceTabSignal.set(tab);
}

export function toggleProjectExpanded(projectId: string) {
  expandedProjectIdsSignal.update((ids) =>
    ids.includes(projectId) ? ids.filter((id) => id !== projectId) : [...ids, projectId],
  );
  saveNow();
}

export function toggleMachineExpanded(machineId: string) {
  expandedMachineIdsSignal.update((ids) =>
    ids.includes(machineId) ? ids.filter((id) => id !== machineId) : [...ids, machineId],
  );
  saveNow();
}

export function toggleProjectsSection() {
  projectsSectionOpenSignal.update((open) => !open);
  saveNow();
}

export function toggleMachinesSection() {
  machinesSectionOpenSignal.update((open) => !open);
  saveNow();
}

export function selectProject(projectId: string) {
  const project = projectById(projectId);
  if (!project) return;
  const projectSessions = sessionsForProject(projectId);
  const currentActive = activeSession();

  batch(() => {
    selectedProjectIdSignal.set(projectId);
    selectedMachineIdSignal.set(project.machineId);
    activeFileIdSignal.set(null);
    if (!expandedProjectIdsSignal().includes(projectId)) {
      expandedProjectIdsSignal.update((ids) => [...ids, projectId]);
    }
    if (currentActive?.projectId !== projectId) {
      activeSessionIdSignal.set(
        projectSessions.length > 0 ? projectSessions[projectSessions.length - 1].id : null,
      );
    }
  });
}

export function selectMachine(machineId: string) {
  const machine = machineById(machineId);
  if (!machine) return;
  batch(() => {
    selectedMachineIdSignal.set(machineId);
    selectedProjectIdSignal.set(null);
    activeSessionIdSignal.set(null);
    activeFileIdSignal.set(null);
    activeWorkspaceTabSignal.set("terminal");
    if (!expandedMachineIdsSignal().includes(machineId)) {
      expandedMachineIdsSignal.update((ids) => [...ids, machineId]);
    }
  });
}

export function selectSession(sessionId: string) {
  const session = sessionsSignal().find((s) => s.id === sessionId);
  if (!session) return;
  batch(() => {
    activeSessionIdSignal.set(sessionId);
    activeFileIdSignal.set(null);
    activeWorkspaceTabSignal.set("terminal");
    selectedMachineIdSignal.set(session.machineId);
    selectedProjectIdSignal.set(session.projectId ?? null);
    if (session.projectId && !expandedProjectIdsSignal().includes(session.projectId)) {
      expandedProjectIdsSignal.update((ids) => [...ids, session.projectId!]);
    }
  });
  liveSessions.get(sessionId)?.termRef?.focus();
}

export async function initWorkspace(): Promise<void> {
  closeAllSessions();
  try {
    sshBinarySignal.set(await detectSshBinary());
  } catch {
    sshBinarySignal.set(null);
  }

  const loaded = await loadInitialWorkspaceState();
  batch(() => {
    machinesSignal.set(loaded.persisted.machines);
    projectsSignal.set(loaded.persisted.projects);
    expandedProjectIdsSignal.set(loaded.persisted.expandedProjectIds);
    expandedMachineIdsSignal.set(loaded.persisted.expandedMachineIds);
    projectsSectionOpenSignal.set(loaded.persisted.projectsSectionOpen);
    machinesSectionOpenSignal.set(loaded.persisted.machinesSectionOpen);
    sidebarWidthSignal.set(loaded.persisted.sidebarWidth);
    sidebarOpenSignal.set(loaded.persisted.sidebarOpen);
    gitSidebarWidthSignal.set(loaded.persisted.gitSidebarWidth);
    gitSidebarOpenSignal.set(loaded.persisted.gitSidebarOpen);
    rightSidebarTabSignal.set(loaded.persisted.rightSidebarTab);
    appearanceSignal.set(loaded.persisted.appearance);
    machinesLockedSignal.set(loaded.locked);
    configSourcePathSignal.set(loaded.configSourcePath);
    sessionsSignal.set([]);
    activeSessionIdSignal.set(null);
    activeFileIdSignal.set(null);
    actionErrorSignal.set(null);

    if (loaded.persisted.projects.length > 0) {
      const firstProj = loaded.persisted.projects[0];
      selectedProjectIdSignal.set(firstProj.id);
      selectedMachineIdSignal.set(firstProj.machineId);
    } else if (loaded.persisted.machines.length > 0) {
      selectedProjectIdSignal.set(null);
      selectedMachineIdSignal.set(loaded.persisted.machines[0].id);
    } else {
      selectedProjectIdSignal.set(null);
      selectedMachineIdSignal.set(null);
    }
    readySignal.set(true);
  });

  if (loaded.persisted.appearance !== "system") {
    setColorScheme(loaded.persisted.appearance);
  }
}

export function closeAllSessions() {
  for (const entry of liveSessions.values()) {
    try {
      entry.handle?.close?.();
    } catch {
      // Ignore cleanup errors.
    }
  }
  liveSessions.clear();

  for (const controller of activeChatControllers.values()) {
    controller.abort();
  }
  activeChatControllers.clear();

  closeSshPool();
}

function buildSshOptions(
  machine: Machine,
  folderPath?: string | null,
  cols?: number,
  rows?: number,
  verbose?: boolean,
): SshConnectOptions {
  return {
    host: machine.host.trim(),
    user: machine.user?.trim() ? machine.user.trim() : null,
    port: machine.port ?? null,
    identityFile: machine.identityFile?.trim() ? machine.identityFile.trim() : null,
    folder: folderPath?.trim() ? folderPath.trim() : null,
    remoteShell: machine.remoteShell ?? "posix",
    extraArgs: machine.extraArgs ?? null,
    cols: cols ?? null,
    rows: rows ?? null,
    verbose: Boolean(verbose),
  };
}

export function buildPreviewForMachine(
  machine: Machine,
  folderPath?: string | null,
): string {
  const target = parseMachineTarget(machine);
  const options = buildSshOptions(machine, folderPath);
  try {
    return buildSshPreview(options, "console");
  } catch {
    return folderPath ? `ssh -t ${target.target} (cd ${folderPath})` : `ssh ${target.target}`;
  }
}

function buildSessionTitle(
  machine: Machine,
  folderLabel?: string,
  folderPath?: string,
): string {
  if (folderLabel?.trim()) return `${machine.name} · ${folderLabel.trim()}`;
  if (folderPath?.trim()) return `${machine.name} · ${folderPath.trim()}`;
  return machine.name;
}

function updateSession(
  sessionId: string,
  updater: (session: TerminalSession) => TerminalSession,
) {
  sessionsSignal.update((list) =>
    list.map((item) => (item.id === sessionId ? updater(item) : item)),
  );
}

function pushTerminalOutput(sessionId: string, chunk: string) {
  const entry = liveSessions.get(sessionId);
  if (!entry) return;
  if (entry.termRef) {
    entry.termRef.write(chunk);
  } else {
    entry.pendingChunks.push(chunk);
  }
}

async function startSessionProcess(
  sessionId: string,
  machine: Machine,
  folderPath?: string,
  verbose?: boolean,
) {
  const entry = liveSessions.get(sessionId);
  if (!entry) return;

  const options = buildSshOptions(machine, folderPath, entry.cols, entry.rows, verbose);

  try {
    pushTerminalOutput(
      sessionId,
      `\x1b[2m$ ${buildSshPreview(options, "embedded")}\x1b[0m\r\n`,
    );
    const handle = await connectEmbeddedSsh(
      options,
      (chunk) => {
        pushTerminalOutput(sessionId, chunk);
      },
      (exit) => {
        const currentEntry = liveSessions.get(sessionId);
        if (!currentEntry) return;
        const okExit = exit.code === 0;
        if (exit.message && !okExit) {
          pushTerminalOutput(sessionId, `\r\n\x1b[31m[${exit.message}]\x1b[0m\r\n`);
        }
        updateSession(sessionId, (s) => ({
          ...s,
          status: okExit ? "exited" : "error",
          exitCode: exit.code ?? null,
          errorMessage: okExit ? undefined : exit.message,
        }));
      },
    );

    const latestEntry = liveSessions.get(sessionId);
    if (!latestEntry) {
      try {
        handle.close();
      } catch {
        // Session was already closed before connect resolved.
      }
      return;
    }

    latestEntry.handle = handle;
    updateSession(sessionId, (s) =>
      s.status === "connecting"
        ? {
            ...s,
            status: "connected",
            commandPreview: handle.commandPreview || s.commandPreview,
          }
        : s,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    pushTerminalOutput(sessionId, `\r\n\x1b[31m[Outpost] ${message}\x1b[0m\r\n`);
    updateSession(sessionId, (s) => ({
      ...s,
      status: "error",
      errorMessage: message,
    }));
  }
}

/**
 * Opens an embedded SSH terminal session strictly for a pre-defined machine.
 * Ad-hoc arbitrary host strings are intentionally refused.
 */
export async function openSshSession(params: {
  machineId: string;
  folderPath?: string;
  folderLabel?: string;
  projectId?: string;
}): Promise<string | null> {
  const machine = machineById(params.machineId);
  if (!machine) {
    actionErrorSignal.set(
      "Cannot connect: only pre-defined machines can be launched.",
    );
    return null;
  }

  actionErrorSignal.set(null);
  const folderPath = params.folderPath?.trim() || undefined;
  const folderLabel = params.folderLabel?.trim() || undefined;
  const sessionId = createId("ssh");
  const commandPreview = buildPreviewForMachine(machine, folderPath);

  liveSessions.set(sessionId, {
    pendingChunks: [],
    cols: 120,
    rows: 32,
  });

  const newSession: TerminalSession = {
    id: sessionId,
    machineId: machine.id,
    projectId: params.projectId,
    folderPath,
    folderLabel,
    title: buildSessionTitle(machine, folderLabel, folderPath),
    status: "connecting",
    commandPreview,
    createdAt: Date.now(),
  };

  batch(() => {
    sessionsSignal.update((list) => [...list, newSession]);
    activeSessionIdSignal.set(sessionId);
    activeFileIdSignal.set(null);
    activeWorkspaceTabSignal.set("terminal");
    selectedMachineIdSignal.set(machine.id);
    if (params.projectId) {
      selectedProjectIdSignal.set(params.projectId);
      if (!expandedProjectIdsSignal().includes(params.projectId)) {
        expandedProjectIdsSignal.update((ids) => [...ids, params.projectId!]);
      }
    } else {
      selectedProjectIdSignal.set(null);
    }
  });

  await startSessionProcess(sessionId, machine, folderPath);
  return sessionId;
}

/**
 * Opens an external Windows Terminal or cmd.exe console window strictly for
 * a pre-defined machine, for password/MFA prompts or full-screen TUIs.
 */
export async function openExternalConsoleSession(params: {
  machineId: string;
  folderPath?: string;
  folderLabel?: string;
}): Promise<boolean> {
  const machine = machineById(params.machineId);
  if (!machine) {
    actionErrorSignal.set(
      "Cannot connect: only pre-defined machines can be launched.",
    );
    return false;
  }

  actionErrorSignal.set(null);
  const folderPath = params.folderPath?.trim() || undefined;
  const title = buildSessionTitle(machine, params.folderLabel, folderPath);

  try {
    await openInExternalConsole(buildSshOptions(machine, folderPath), title);
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    actionErrorSignal.set(message);
    return false;
  }
}

export function attachTerminalRef(sessionId: string, ref: TerminalRef) {
  const entry = liveSessions.get(sessionId);
  if (!entry) return;
  entry.termRef = ref;

  if (entry.pendingChunks.length > 0) {
    const queued = entry.pendingChunks.splice(0, entry.pendingChunks.length);
    for (const chunk of queued) {
      ref.write(chunk);
    }
  }

  if (activeSessionIdSignal() === sessionId) {
    ref.focus();
  }
}

export function sendTerminalInput(sessionId: string, data: string) {
  const entry = liveSessions.get(sessionId);
  if (!entry?.handle) return;
  try {
    if (entry.handle.alive) {
      entry.handle.write?.(data);
    }
  } catch {
    // Session ended while input was dispatched.
  }
}

export function resizeTerminalSession(sessionId: string, cols: number, rows: number) {
  const entry = liveSessions.get(sessionId);
  if (!entry) return;
  entry.cols = cols;
  entry.rows = rows;
  if (!entry.handle) return;
  try {
    if (entry.handle.alive) {
      entry.handle.resize?.(cols, rows);
    }
  } catch {
    // Ignore resize after process exit.
  }
}

export function setSessionRemoteTitle(sessionId: string, title: string) {
  const clean = title.trim();
  if (!clean) return;
  updateSession(sessionId, (s) => ({ ...s, remoteTitle: clean }));
}

export function clearTerminalSession(sessionId: string) {
  liveSessions.get(sessionId)?.termRef?.reset();
}

export async function reconnectSession(
  sessionId: string,
  opts?: { verbose?: boolean },
) {
  const session = sessionsSignal().find((s) => s.id === sessionId);
  if (!session) return;
  const machine = machineById(session.machineId);
  if (!machine) return;

  const entry = liveSessions.get(sessionId);
  if (entry?.handle) {
    try {
      entry.handle.close();
    } catch {
      // Ignore close error.
    }
    entry.handle = undefined;
  }

  pushTerminalOutput(
    sessionId,
    `\r\n--- Reconnecting to ${machine.name}${opts?.verbose ? " (verbose -v)" : ""} ---\r\n`,
  );
  updateSession(sessionId, (s) => ({
    ...s,
    status: "connecting",
    exitCode: undefined,
    errorMessage: undefined,
  }));

  await startSessionProcess(sessionId, machine, session.folderPath, opts?.verbose);
}

export function closeSession(sessionId: string) {
  const entry = liveSessions.get(sessionId);
  if (entry) {
    try {
      entry.handle?.close?.();
    } catch {
      // Ignore close errors.
    }
    liveSessions.delete(sessionId);
  }

  const remaining = sessionsSignal().filter((s) => s.id !== sessionId);
  const wasActive = activeSessionIdSignal() === sessionId;

  batch(() => {
    sessionsSignal.set(remaining);
    if (wasActive) {
      const currentProjectId = selectedProjectIdSignal();
      const projectMatches = currentProjectId
        ? remaining.filter((s) => s.projectId === currentProjectId)
        : [];
      if (projectMatches.length > 0) {
        activeSessionIdSignal.set(projectMatches[projectMatches.length - 1].id);
      } else if (remaining.length > 0 && !currentProjectId) {
        activeSessionIdSignal.set(remaining[remaining.length - 1].id);
      } else {
        activeSessionIdSignal.set(null);
      }
    }
  });
}

export function addMachine(input: Omit<Machine, "id" | "savedFolders">): string | null {
  if (machinesLockedSignal()) {
    actionErrorSignal.set("Machines are locked by your machines.json configuration.");
    return null;
  }
  const id = createId("machine");
  const created: Machine = {
    ...input,
    id,
    name: input.name.trim(),
    host: input.host.trim(),
    user: input.user?.trim() || undefined,
    identityFile: input.identityFile?.trim() || undefined,
    description: input.description?.trim() || undefined,
    savedFolders: [],
  };

  batch(() => {
    machinesSignal.update((list) => [...list, created]);
    machinesSectionOpenSignal.set(true);
    expandedMachineIdsSignal.update((ids) => (ids.includes(id) ? ids : [...ids, id]));
    selectedMachineIdSignal.set(id);
    selectedProjectIdSignal.set(null);
    activeSessionIdSignal.set(null);
  });
  saveNow();
  return id;
}

export function updateMachine(
  machineId: string,
  patch: Partial<Omit<Machine, "id" | "savedFolders">>,
): boolean {
  if (machinesLockedSignal()) {
    actionErrorSignal.set("Machines are locked by your machines.json configuration.");
    return false;
  }

  machinesSignal.update((list) =>
    list.map((m) => {
      if (m.id !== machineId) return m;
      return {
        ...m,
        ...patch,
        name: patch.name !== undefined ? patch.name.trim() : m.name,
        host: patch.host !== undefined ? patch.host.trim() : m.host,
        user: patch.user !== undefined ? patch.user.trim() || undefined : m.user,
        identityFile:
          patch.identityFile !== undefined
            ? patch.identityFile.trim() || undefined
            : m.identityFile,
        description:
          patch.description !== undefined
            ? patch.description.trim() || undefined
            : m.description,
      };
    }),
  );
  saveNow();
  return true;
}

export function deleteMachine(machineId: string): boolean {
  if (machinesLockedSignal()) {
    actionErrorSignal.set("Machines are locked by your machines.json configuration.");
    return false;
  }

  const doomedSessionIds = sessionsSignal()
    .filter((s) => s.machineId === machineId)
    .map((s) => s.id);
  for (const sid of doomedSessionIds) {
    closeSession(sid);
  }

  batch(() => {
    machinesSignal.update((list) => list.filter((m) => m.id !== machineId));
    projectsSignal.update((list) => list.filter((p) => p.machineId !== machineId));
    if (selectedMachineIdSignal() === machineId) {
      const nextMachine = machinesSignal()[0] ?? null;
      selectedMachineIdSignal.set(nextMachine?.id ?? null);
    }
    if (
      selectedProjectIdSignal() &&
      !projectsSignal().some((p) => p.id === selectedProjectIdSignal())
    ) {
      selectedProjectIdSignal.set(projectsSignal()[0]?.id ?? null);
    }
  });
  saveNow();
  return true;
}

function describeImportedHost(entry: DiscoveredHost): string {
  const details: string[] = [];
  if (entry.hostName?.trim()) details.push(entry.hostName.trim());
  if (entry.user?.trim()) details.push(`user: ${entry.user.trim()}`);
  if (entry.port) details.push(`port ${entry.port}`);
  return details.length > 0
    ? `Imported from ~/.ssh/config (${details.join(" · ")})`
    : "Imported from ~/.ssh/config";
}

export function importDiscoveredHosts(hosts: readonly DiscoveredHost[]): number {
  if (machinesLockedSignal()) {
    actionErrorSignal.set("Machines are locked by your machines.json configuration.");
    return 0;
  }

  const existingAliases = new Set(
    machinesSignal()
      .filter((m) => !m.user?.trim())
      .map((m) => m.host.toLowerCase()),
  );
  const added: Machine[] = [];

  for (const entry of hosts) {
    const key = entry.alias.toLowerCase();
    if (existingAliases.has(key)) continue;
    existingAliases.add(key);

    added.push({
      id: createId("machine"),
      name: entry.alias,
      host: entry.alias,
      // Leave user, port, and identityFile unset so `ssh <alias>` resolves all directives from ~/.ssh/config.
      remoteShell: "posix",
      description: describeImportedHost(entry),
      savedFolders: [],
    });
  }

  if (added.length > 0) {
    batch(() => {
      machinesSignal.update((list) => [...list, ...added]);
      machinesSectionOpenSignal.set(true);
      expandedMachineIdsSignal.update((ids) => [
        ...ids,
        ...added.map((m) => m.id).filter((id) => !ids.includes(id)),
      ]);
      selectedMachineIdSignal.set(added[0].id);
      selectedProjectIdSignal.set(null);
      activeSessionIdSignal.set(null);
    });
    saveNow();
  }

  return added.length;
}

export function addSavedFolder(
  machineId: string,
  input: { label: string; path: string; pinned?: boolean },
): SavedFolder | null {
  const machine = machineById(machineId);
  if (!machine) return null;

  const cleanPath = input.path.trim();
  const cleanLabel = input.label.trim() || cleanPath;
  if (!cleanPath) return null;

  const folder: SavedFolder = {
    id: createId("folder"),
    label: cleanLabel,
    path: cleanPath,
    pinned: Boolean(input.pinned),
  };

  batch(() => {
    machinesSignal.update((list) =>
      list.map((m) =>
        m.id === machineId
          ? { ...m, savedFolders: [...m.savedFolders, folder] }
          : m,
      ),
    );
    if (!expandedMachineIdsSignal().includes(machineId)) {
      expandedMachineIdsSignal.update((ids) => [...ids, machineId]);
    }
  });
  saveNow();
  return folder;
}

export function updateSavedFolder(
  machineId: string,
  folderId: string,
  patch: { label?: string; path?: string; pinned?: boolean },
) {
  machinesSignal.update((list) =>
    list.map((m) => {
      if (m.id !== machineId) return m;
      return {
        ...m,
        savedFolders: m.savedFolders.map((f) => {
          if (f.id !== folderId) return f;
          const nextPath = patch.path !== undefined ? patch.path.trim() : f.path;
          const nextLabel =
            patch.label !== undefined ? patch.label.trim() || nextPath : f.label;
          return {
            ...f,
            label: nextLabel,
            path: nextPath,
            pinned: patch.pinned !== undefined ? patch.pinned : f.pinned,
          };
        }),
      };
    }),
  );
  saveNow();
}

export function deleteSavedFolder(machineId: string, folderId: string) {
  machinesSignal.update((list) =>
    list.map((m) =>
      m.id === machineId
        ? { ...m, savedFolders: m.savedFolders.filter((f) => f.id !== folderId) }
        : m,
    ),
  );
  saveNow();
}

export function togglePinFolder(machineId: string, folderId: string) {
  machinesSignal.update((list) =>
    list.map((m) =>
      m.id === machineId
        ? {
            ...m,
            savedFolders: m.savedFolders.map((f) =>
              f.id === folderId ? { ...f, pinned: !f.pinned } : f,
            ),
          }
        : m,
    ),
  );
  saveNow();
}

export function addProject(input: {
  name: string;
  machineId: string;
  folderPath: string;
  folderLabel?: string;
}): string | null {
  const machine = machineById(input.machineId);
  if (!machine) return null;

  const id = createId("proj");
  const project: Project = {
    id,
    name: input.name.trim(),
    machineId: input.machineId,
    folderPath: input.folderPath.trim(),
    folderLabel: input.folderLabel?.trim() || undefined,
    createdAt: Date.now(),
  };

  batch(() => {
    projectsSignal.update((list) => [...list, project]);
    projectsSectionOpenSignal.set(true);
    expandedProjectIdsSignal.update((ids) => [...ids, id]);
    selectedProjectIdSignal.set(id);
    selectedMachineIdSignal.set(machine.id);
    activeSessionIdSignal.set(null);
  });
  saveNow();
  return id;
}

export function updateProject(
  projectId: string,
  patch: { name?: string; machineId?: string; folderPath?: string; folderLabel?: string },
) {
  projectsSignal.update((list) =>
    list.map((p) => {
      if (p.id !== projectId) return p;
      return {
        ...p,
        name: patch.name !== undefined ? patch.name.trim() : p.name,
        machineId: patch.machineId ?? p.machineId,
        folderPath: patch.folderPath !== undefined ? patch.folderPath.trim() : p.folderPath,
        folderLabel:
          patch.folderLabel !== undefined
            ? patch.folderLabel.trim() || undefined
            : p.folderLabel,
      };
    }),
  );
  saveNow();
}

export function deleteProject(projectId: string) {
  const doomed = sessionsSignal()
    .filter((s) => s.projectId === projectId)
    .map((s) => s.id);
  for (const sid of doomed) {
    closeSession(sid);
  }

  batch(() => {
    projectsSignal.update((list) => list.filter((p) => p.id !== projectId));
    if (selectedProjectIdSignal() === projectId) {
      const next = projectsSignal()[0] ?? null;
      selectedProjectIdSignal.set(next?.id ?? null);
      if (next) {
        selectedMachineIdSignal.set(next.machineId);
      }
    }
  });
  saveNow();
}

export async function sendChatMessage(projectId: string, text: string): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;

  const project = projectById(projectId);
  if (!project) return;
  const machine = machineById(project.machineId);
  if (!machine) return;

  const userMsg: ChatMessage = {
    id: createId("msg"),
    role: "user",
    content: trimmed,
    createdAt: Date.now(),
  };

  const assistantId = createId("msg");
  const assistantMsg: ChatMessage = {
    id: assistantId,
    role: "assistant",
    content: "",
    createdAt: Date.now(),
    streaming: true,
  };

  const history = [...(chatThreadsSignal()[projectId] ?? []), userMsg];
  chatThreadsSignal.update((map) => ({
    ...map,
    [projectId]: [...history, assistantMsg],
  }));

  const controller = new AbortController();
  activeChatControllers.get(projectId)?.abort();
  activeChatControllers.set(projectId, controller);

  const provider = activeAiProvider();
  try {
    for await (const ev of provider.sendMessage({
      project,
      machine,
      folderPath: project.folderPath,
      messages: history,
      abortSignal: controller.signal,
    })) {
      if (ev.type === "delta") {
        chatThreadsSignal.update((map) => ({
          ...map,
          [projectId]: (map[projectId] ?? []).map((m) =>
            m.id === assistantId ? { ...m, content: m.content + ev.text } : m,
          ),
        }));
      } else if (ev.type === "error") {
        chatThreadsSignal.update((map) => ({
          ...map,
          [projectId]: (map[projectId] ?? []).map((m) =>
            m.id === assistantId
              ? { ...m, streaming: false, error: ev.message, content: m.content || ev.message }
              : m,
          ),
        }));
      } else if (ev.type === "done") {
        chatThreadsSignal.update((map) => ({
          ...map,
          [projectId]: (map[projectId] ?? []).map((m) =>
            m.id === assistantId ? { ...m, streaming: false } : m,
          ),
        }));
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    chatThreadsSignal.update((map) => ({
      ...map,
      [projectId]: (map[projectId] ?? []).map((m) =>
        m.id === assistantId
          ? { ...m, streaming: false, error: message, content: m.content || message }
          : m,
      ),
    }));
  } finally {
    chatThreadsSignal.update((map) => ({
      ...map,
      [projectId]: (map[projectId] ?? []).map((m) =>
        m.id === assistantId && m.streaming ? { ...m, streaming: false } : m,
      ),
    }));
    if (activeChatControllers.get(projectId) === controller) {
      activeChatControllers.delete(projectId);
    }
  }
}

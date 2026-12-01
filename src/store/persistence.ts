import { Storage } from "nsh";
import { type MachineConfig, type SavedFolderConfig, Ssh } from "outpost-native";
import type { AppearancePref, Machine, Project, SavedFolder } from "./types";

const STORAGE_KEY = "outpost:v1:state";

export interface PersistedWorkspaceState {
  version: 1;
  machines: Machine[];
  projects: Project[];
  expandedProjectIds: string[];
  expandedMachineIds: string[];
  sidebarWidth: number;
  sidebarOpen: boolean;
  appearance: AppearancePref;
}

export interface LoadedWorkspaceState {
  persisted: PersistedWorkspaceState;
  locked: boolean;
  configSourcePath: string | null;
}

function normalizeFolder(folder: SavedFolderConfig): SavedFolder {
  return {
    id: folder.id,
    label: folder.label,
    path: folder.path,
    pinned: Boolean(folder.pinned),
  };
}

function normalizeMachine(machine: MachineConfig): Machine {
  return {
    id: machine.id,
    name: machine.name,
    host: machine.host,
    user: machine.user ?? undefined,
    port: machine.port ?? undefined,
    identityFile: machine.identityFile ?? undefined,
    remoteShell: machine.remoteShell ?? "posix",
    description: machine.description ?? undefined,
    extraArgs: machine.extraArgs ?? undefined,
    savedFolders: (machine.savedFolders ?? []).map(normalizeFolder),
  };
}

export function toMachineConfigs(machines: readonly Machine[]): MachineConfig[] {
  return machines.map((m) => ({
    id: m.id,
    name: m.name,
    host: m.host,
    user: m.user?.trim() ? m.user.trim() : null,
    port: m.port ?? null,
    identityFile: m.identityFile?.trim() ? m.identityFile.trim() : null,
    remoteShell: m.remoteShell ?? "posix",
    description: m.description?.trim() ? m.description.trim() : null,
    extraArgs: m.extraArgs && m.extraArgs.length > 0 ? m.extraArgs : null,
    savedFolders: m.savedFolders.map((f) => ({
      id: f.id,
      label: f.label,
      path: f.path,
      pinned: Boolean(f.pinned),
    })),
  }));
}

export function seedStarterState(): PersistedWorkspaceState {
  const machines: Machine[] = [
    {
      id: "dev-linux-01",
      name: "dev-linux-01",
      host: "dev-linux-01.internal",
      remoteShell: "posix",
      description:
        "Example machine with no SSH user set. OpenSSH uses ~/.ssh/config or your Windows username.",
      savedFolders: [
        {
          id: "folder-srv-api",
          label: "API Service",
          path: "/srv/api",
          pinned: true,
        },
        {
          id: "folder-workspace",
          label: "Home Workspace",
          path: "~/workspace",
          pinned: false,
        },
      ],
    },
    {
      id: "build-box-02",
      name: "build-box-02",
      host: "deploy@10.20.4.18",
      port: 2222,
      remoteShell: "posix",
      description:
        "Example machine using inline username@host syntax and a custom SSH port.",
      savedFolders: [
        {
          id: "folder-builds",
          label: "Builds",
          path: "/opt/builds",
          pinned: true,
        },
      ],
    },
  ];

  const projects: Project[] = [
    {
      id: "proj-api-service",
      name: "API Service",
      machineId: "dev-linux-01",
      folderPath: "/srv/api",
      folderLabel: "API Service",
      createdAt: Date.now(),
    },
  ];

  return {
    version: 1,
    machines,
    projects,
    expandedProjectIds: ["proj-api-service"],
    expandedMachineIds: ["dev-linux-01"],
    sidebarWidth: 280,
    sidebarOpen: true,
    appearance: "system",
  };
}

function mergeFolders(
  baseFolders: readonly SavedFolder[],
  userFolders: readonly SavedFolder[],
): SavedFolder[] {
  const merged = [...baseFolders];
  const seenPaths = new Set(baseFolders.map((f) => f.path));
  for (const folder of userFolders) {
    if (!seenPaths.has(folder.path)) {
      merged.push(folder);
      seenPaths.add(folder.path);
    }
  }
  return merged;
}

export async function loadInitialWorkspaceState(): Promise<LoadedWorkspaceState> {
  let stored: Partial<PersistedWorkspaceState> | null = null;
  try {
    const raw = await Storage.getItem(STORAGE_KEY);
    if (raw) {
      stored = JSON.parse(raw) as Partial<PersistedWorkspaceState>;
    }
  } catch {
    stored = null;
  }

  let diskConfig: ReturnType<typeof Ssh.loadMachinesConfig> = {
    sourcePath: null,
    locked: false,
    machines: [],
  };
  try {
    diskConfig = Ssh.loadMachinesConfig();
  } catch {
    diskConfig = { sourcePath: null, locked: false, machines: [] };
  }

  const starter = seedStarterState();
  const storedMachines = Array.isArray(stored?.machines) ? stored.machines : null;

  let machines: Machine[];
  if (diskConfig.locked) {
    const storedById = new Map((storedMachines ?? []).map((m) => [m.id, m]));
    machines = diskConfig.machines.map((diskMachine) => {
      const normalized = normalizeMachine(diskMachine);
      const savedUserMachine = storedById.get(normalized.id);
      return savedUserMachine
        ? {
            ...normalized,
            savedFolders: mergeFolders(
              normalized.savedFolders,
              savedUserMachine.savedFolders ?? [],
            ),
          }
        : normalized;
    });
  } else if (storedMachines !== null) {
    machines = storedMachines;
  } else if (diskConfig.machines.length > 0) {
    machines = diskConfig.machines.map(normalizeMachine);
  } else {
    machines = starter.machines;
  }

  const validMachineIds = new Set(machines.map((m) => m.id));
  const rawProjects = Array.isArray(stored?.projects)
    ? stored.projects
    : storedMachines === null && validMachineIds.has("dev-linux-01")
      ? starter.projects
      : [];

  const projects = rawProjects.filter((p) => validMachineIds.has(p.machineId));
  const expandedProjectIds = Array.isArray(stored?.expandedProjectIds)
    ? stored.expandedProjectIds
    : projects.map((p) => p.id);
  const expandedMachineIds = Array.isArray(stored?.expandedMachineIds)
    ? stored.expandedMachineIds
    : machines.slice(0, 2).map((m) => m.id);

  const sidebarWidth =
    typeof stored?.sidebarWidth === "number" &&
    stored.sidebarWidth >= 220 &&
    stored.sidebarWidth <= 420
      ? stored.sidebarWidth
      : 280;

  const sidebarOpen =
    typeof stored?.sidebarOpen === "boolean" ? stored.sidebarOpen : true;

  const appearance: AppearancePref =
    stored?.appearance === "dark" ||
    stored?.appearance === "light" ||
    stored?.appearance === "system"
      ? stored.appearance
      : "system";

  return {
    persisted: {
      version: 1,
      machines,
      projects,
      expandedProjectIds,
      expandedMachineIds,
      sidebarWidth,
      sidebarOpen,
      appearance,
    },
    locked: Boolean(diskConfig.locked),
    configSourcePath: diskConfig.sourcePath ?? null,
  };
}

export async function persistWorkspaceState(
  state: PersistedWorkspaceState,
  locked: boolean,
): Promise<void> {
  try {
    await Storage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep in-memory state usable even if storage quota is reached.
  }

  if (!locked) {
    try {
      Ssh.saveMachinesConfig(toMachineConfigs(state.machines), false);
    } catch {
      // Ignore write errors in locked/headless test environments.
    }
  }
}

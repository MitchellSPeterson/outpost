import fs from "fs/promises";
import type { Machine } from "../store/types";

export interface MachinesConfigFile {
  sourcePath: string | null;
  locked: boolean;
  machines: Machine[];
}

interface RawMachinesDocument {
  locked?: unknown;
  machines?: unknown;
}

const SIDECAR_PATH = "${pluginDir}/machines.json";
const USER_MACHINES_PATH = "${dataDir}/machines.json";

function normalizeMachinesList(raw: unknown): Machine[] {
  if (!Array.isArray(raw)) return [];
  const out: Machine[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    if (typeof obj.id !== "string" || typeof obj.name !== "string" || typeof obj.host !== "string") {
      continue;
    }
    const rawFolders = Array.isArray(obj.savedFolders) ? obj.savedFolders : [];
    const savedFolders = rawFolders
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === "object"))
      .filter((f) => typeof f.id === "string" && typeof f.path === "string")
      .map((f) => ({
        id: f.id as string,
        label: typeof f.label === "string" && f.label.trim() ? f.label : (f.path as string),
        path: f.path as string,
        pinned: Boolean(f.pinned),
      }));

    out.push({
      id: obj.id,
      name: obj.name,
      host: obj.host,
      user: typeof obj.user === "string" && obj.user.trim() ? obj.user.trim() : undefined,
      port: typeof obj.port === "number" && Number.isInteger(obj.port) ? obj.port : undefined,
      identityFile:
        typeof obj.identityFile === "string" && obj.identityFile.trim()
          ? obj.identityFile.trim()
          : undefined,
      remoteShell:
        obj.remoteShell === "posix" ||
        obj.remoteShell === "powershell" ||
        obj.remoteShell === "cmd"
          ? obj.remoteShell
          : "posix",
      description:
        typeof obj.description === "string" && obj.description.trim()
          ? obj.description.trim()
          : undefined,
      extraArgs: Array.isArray(obj.extraArgs)
        ? obj.extraArgs.filter((v): v is string => typeof v === "string")
        : undefined,
      savedFolders,
    });
  }
  return out;
}

async function tryReadMachinesFile(filePath: string): Promise<MachinesConfigFile | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    if (typeof raw !== "string" || !raw.trim()) return null;
    const parsed = JSON.parse(raw) as RawMachinesDocument;
    return {
      sourcePath: filePath,
      locked: Boolean(parsed.locked),
      machines: normalizeMachinesList(parsed.machines),
    };
  } catch {
    return null;
  }
}

/**
 * Loads `machines.json` from the app bundle directory (`${pluginDir}/machines.json`)
 * first, then from the app data directory (`${dataDir}/machines.json`).
 */
export async function loadMachinesConfig(): Promise<MachinesConfigFile> {
  const sidecar = await tryReadMachinesFile(SIDECAR_PATH);
  if (sidecar) return sidecar;

  const userConfig = await tryReadMachinesFile(USER_MACHINES_PATH);
  if (userConfig) return userConfig;

  return { sourcePath: null, locked: false, machines: [] };
}

/**
 * Saves `machines.json` to `${dataDir}/machines.json` unless an admin-locked
 * sidecar `machines.json` forbids edits.
 */
export async function saveMachinesConfig(
  machines: readonly Machine[],
  locked: boolean,
): Promise<string | null> {
  const sidecar = await tryReadMachinesFile(SIDECAR_PATH);
  if (sidecar?.locked) {
    throw new Error(`Machine definitions are locked by ${SIDECAR_PATH}.`);
  }

  const cleanMachines = machines.map((m) => ({
    id: m.id,
    name: m.name,
    host: m.host,
    ...(m.user?.trim() ? { user: m.user.trim() } : {}),
    ...(m.port ? { port: m.port } : {}),
    ...(m.identityFile?.trim() ? { identityFile: m.identityFile.trim() } : {}),
    ...(m.remoteShell ? { remoteShell: m.remoteShell } : {}),
    ...(m.description?.trim() ? { description: m.description.trim() } : {}),
    ...(m.extraArgs && m.extraArgs.length > 0 ? { extraArgs: m.extraArgs } : {}),
    savedFolders: m.savedFolders.map((f) => ({
      id: f.id,
      label: f.label,
      path: f.path,
      pinned: Boolean(f.pinned),
    })),
  }));

  await fs.writeFile(
    USER_MACHINES_PATH,
    JSON.stringify({ locked, machines: cleanMachines }, null, 2),
  );
  return USER_MACHINES_PATH;
}

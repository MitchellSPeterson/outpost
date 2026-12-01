import { signal } from "nsh";
import * as filesRemote from "../files/remote";
import type {
  DirectoryCacheEntry,
  FileTreeEntry,
  OpenRemoteFile,
  ProjectFilesState,
} from "../files/types";
import { createId, type Machine, type Project } from "./types";
import {
  activeFileId,
  machineById,
  projectById,
  setActiveFileId,
  setWorkspaceTab,
} from "./workspace";

const DEFAULT_PROJECT_FILES: ProjectFilesState = {
  directories: {},
  expandedDirs: [],
  showHidden: false,
  filterQuery: "",
};

interface CachedFileContent {
  content: string;
  sizeBytes: number;
  truncated: boolean;
  binary: boolean;
}

const MAX_FILE_CACHE_ENTRIES = 30;
const fileContentCache = new Map<string, CachedFileContent>();

const filesByProjectSignal = signal<Record<string, ProjectFilesState>>({});
const openFilesSignal = signal<OpenRemoteFile[]>([]);

const dirSeqByKey = new Map<string, number>();
const preloadSeqByProject = new Map<string, number>();
const fileSeqById = new Map<string, number>();

function fileCacheKey(projectId: string, relPath: string): string {
  return `${projectId}:${relPath}`;
}

function getCachedFile(
  projectId: string,
  relPath: string,
): CachedFileContent | null {
  const key = fileCacheKey(projectId, relPath);
  const hit = fileContentCache.get(key);
  if (!hit) return null;
  // Refresh LRU recency.
  fileContentCache.delete(key);
  fileContentCache.set(key, hit);
  return hit;
}

function setCachedFile(
  projectId: string,
  relPath: string,
  value: CachedFileContent,
) {
  const key = fileCacheKey(projectId, relPath);
  if (fileContentCache.has(key)) {
    fileContentCache.delete(key);
  }
  fileContentCache.set(key, value);
  while (fileContentCache.size > MAX_FILE_CACHE_ENTRIES) {
    const oldest = fileContentCache.keys().next().value;
    if (oldest === undefined) break;
    fileContentCache.delete(oldest);
  }
}

function clearCachedFilesForProject(projectId: string) {
  const prefix = `${projectId}:`;
  for (const key of Array.from(fileContentCache.keys())) {
    if (key.startsWith(prefix)) {
      fileContentCache.delete(key);
    }
  }
}

export function projectFilesState(
  projectId: string | null | undefined,
): ProjectFilesState {
  if (!projectId) return DEFAULT_PROJECT_FILES;
  return filesByProjectSignal()[projectId] ?? DEFAULT_PROJECT_FILES;
}

export const openFiles = () => openFilesSignal();

export function openFilesForProject(projectId: string): OpenRemoteFile[] {
  return openFilesSignal().filter((f) => f.projectId === projectId);
}

export function activeOpenFile(): OpenRemoteFile | null {
  const id = activeFileId();
  if (!id) return null;
  return openFilesSignal().find((f) => f.id === id) ?? null;
}

function patchProjectFiles(
  projectId: string,
  updater: (prev: ProjectFilesState) => ProjectFilesState,
) {
  filesByProjectSignal.update((map) => ({
    ...map,
    [projectId]: updater(map[projectId] ?? DEFAULT_PROJECT_FILES),
  }));
}

function resolveProjectTarget(
  projectId: string,
): { project: Project; machine: Machine } | null {
  const project = projectById(projectId);
  if (!project) return null;
  const machine = machineById(project.machineId);
  if (!machine) return null;
  return { project, machine };
}

function patchDirectory(
  projectId: string,
  relDir: string,
  entry: DirectoryCacheEntry,
) {
  patchProjectFiles(projectId, (prev) => ({
    ...prev,
    directories: {
      ...prev.directories,
      [relDir]: entry,
    },
  }));
}

export async function loadDirectory(
  projectId: string,
  relDir: string,
  opts?: { force?: boolean },
): Promise<void> {
  const target = resolveProjectTarget(projectId);
  if (!target) return;

  const existing = projectFilesState(projectId).directories[relDir];
  if (existing && !existing.error && !opts?.force) {
    return;
  }

  const key = `${projectId}:${relDir}`;
  const seq = (dirSeqByKey.get(key) ?? 0) + 1;
  dirSeqByKey.set(key, seq);

  patchDirectory(projectId, relDir, {
    loading: true,
    error: null,
    entries: existing?.entries ?? [],
  });

  try {
    const entries = await filesRemote.listRemoteDirectory(
      target.machine,
      target.project.folderPath,
      relDir,
    );
    if (dirSeqByKey.get(key) !== seq) return;
    patchDirectory(projectId, relDir, {
      loading: false,
      error: null,
      entries,
    });
  } catch (err) {
    if (dirSeqByKey.get(key) !== seq) return;
    const message = err instanceof Error ? err.message : String(err);
    patchDirectory(projectId, relDir, {
      loading: false,
      error: message,
      entries: existing?.entries ?? [],
    });
  }
}

export async function preloadProjectFiles(
  projectId: string,
  opts?: { force?: boolean },
): Promise<void> {
  const target = resolveProjectTarget(projectId);
  if (!target) return;

  const existingRoot = projectFilesState(projectId).directories[""];
  if (existingRoot && !existingRoot.error && !opts?.force) {
    return;
  }

  const seq = (preloadSeqByProject.get(projectId) ?? 0) + 1;
  preloadSeqByProject.set(projectId, seq);

  patchDirectory(projectId, "", {
    loading: true,
    error: null,
    entries: existingRoot?.entries ?? [],
  });

  try {
    const preloaded = await filesRemote.fetchProjectFileTree(
      target.machine,
      target.project.folderPath,
      4,
    );
    if (preloadSeqByProject.get(projectId) !== seq) return;
    patchProjectFiles(projectId, (prev) => ({
      ...prev,
      directories: opts?.force
        ? preloaded
        : { ...preloaded, ...prev.directories, "": preloaded[""] ?? prev.directories[""] },
    }));
  } catch (err) {
    if (preloadSeqByProject.get(projectId) !== seq) return;
    const message = err instanceof Error ? err.message : String(err);
    patchDirectory(projectId, "", {
      loading: false,
      error: message,
      entries: existingRoot?.entries ?? [],
    });
  }
}

export async function refreshFileExplorer(projectId: string): Promise<void> {
  clearCachedFilesForProject(projectId);
  const prevExpanded = projectFilesState(projectId).expandedDirs.filter((d) => d !== "");
  await preloadProjectFiles(projectId, { force: true });

  const updatedDirs = projectFilesState(projectId).directories;
  const dirsToReload = prevExpanded.filter((d) => !updatedDirs[d]);
  if (dirsToReload.length > 0) {
    await Promise.all(
      dirsToReload.map((dir) => loadDirectory(projectId, dir, { force: true })),
    );
  }
}

export function toggleDirectory(projectId: string, relDir: string) {
  const current = projectFilesState(projectId);
  const isExpanded = current.expandedDirs.includes(relDir);

  if (isExpanded) {
    patchProjectFiles(projectId, (prev) => ({
      ...prev,
      expandedDirs: prev.expandedDirs.filter((d) => d !== relDir),
    }));
    return;
  }

  patchProjectFiles(projectId, (prev) => ({
    ...prev,
    expandedDirs: prev.expandedDirs.includes(relDir)
      ? prev.expandedDirs
      : [...prev.expandedDirs, relDir],
  }));

  const cached = current.directories[relDir];
  if (!cached || cached.error) {
    void loadDirectory(projectId, relDir);
  }
}

export function setFileFilter(projectId: string, query: string) {
  patchProjectFiles(projectId, (prev) => ({
    ...prev,
    filterQuery: query,
  }));
}

export function toggleShowHiddenFiles(projectId: string) {
  patchProjectFiles(projectId, (prev) => ({
    ...prev,
    showHidden: !prev.showHidden,
  }));
}

function patchOpenFile(
  fileId: string,
  updater: (prev: OpenRemoteFile) => OpenRemoteFile,
) {
  openFilesSignal.update((list) =>
    list.map((item) => (item.id === fileId ? updater(item) : item)),
  );
}

async function fetchOpenFileContent(
  fileId: string,
  projectId: string,
  machine: Machine,
  projectFolder: string,
  relPath: string,
): Promise<void> {
  const seq = (fileSeqById.get(fileId) ?? 0) + 1;
  fileSeqById.set(fileId, seq);

  try {
    const result = await filesRemote.readRemoteFile(machine, projectFolder, relPath);
    if (fileSeqById.get(fileId) !== seq) return;
    setCachedFile(projectId, relPath, {
      content: result.content,
      sizeBytes: result.sizeBytes,
      truncated: result.truncated,
      binary: result.binary,
    });
    patchOpenFile(fileId, (prev) => ({
      ...prev,
      content: result.content,
      sizeBytes: result.sizeBytes,
      truncated: result.truncated,
      binary: result.binary,
      loading: false,
      error: null,
    }));
  } catch (err) {
    if (fileSeqById.get(fileId) !== seq) return;
    const message = err instanceof Error ? err.message : String(err);
    patchOpenFile(fileId, (prev) => ({
      ...prev,
      loading: false,
      error: message,
    }));
  }
}

export async function openRemoteFile(
  projectId: string,
  entry: Pick<FileTreeEntry, "path" | "name">,
): Promise<void> {
  const target = resolveProjectTarget(projectId);
  if (!target) return;

  const existing = openFilesSignal().find(
    (f) => f.projectId === projectId && f.path === entry.path,
  );
  if (existing) {
    setActiveFileId(existing.id);
    setWorkspaceTab("terminal");
    if (existing.error) {
      await reloadOpenFile(existing.id);
    }
    return;
  }

  const cached = getCachedFile(projectId, entry.path);
  const fileId = createId("file");
  const newFile: OpenRemoteFile = cached
    ? {
        id: fileId,
        projectId,
        machineId: target.machine.id,
        path: entry.path,
        name: entry.name,
        content: cached.content,
        sizeBytes: cached.sizeBytes,
        truncated: cached.truncated,
        binary: cached.binary,
        loading: false,
        error: null,
      }
    : {
        id: fileId,
        projectId,
        machineId: target.machine.id,
        path: entry.path,
        name: entry.name,
        content: "",
        sizeBytes: 0,
        truncated: false,
        binary: false,
        loading: true,
        error: null,
      };

  openFilesSignal.update((list) => [...list, newFile]);
  setActiveFileId(fileId);
  setWorkspaceTab("terminal");
  if (!cached) {
    await fetchOpenFileContent(
      fileId,
      projectId,
      target.machine,
      target.project.folderPath,
      entry.path,
    );
  }
}

export async function reloadOpenFile(fileId: string): Promise<void> {
  const file = openFilesSignal().find((f) => f.id === fileId);
  if (!file) return;
  const target = resolveProjectTarget(file.projectId);
  if (!target) return;

  fileContentCache.delete(fileCacheKey(file.projectId, file.path));
  patchOpenFile(fileId, (prev) => ({
    ...prev,
    loading: true,
    error: null,
  }));
  await fetchOpenFileContent(
    fileId,
    file.projectId,
    target.machine,
    target.project.folderPath,
    file.path,
  );
}

export function selectOpenFile(fileId: string) {
  const file = openFilesSignal().find((f) => f.id === fileId);
  if (!file) return;
  setActiveFileId(fileId);
  setWorkspaceTab("terminal");
}

export function closeOpenFile(fileId: string) {
  const target = openFilesSignal().find((f) => f.id === fileId);
  if (!target) return;
  const remaining = openFilesSignal().filter((f) => f.id !== fileId);
  openFilesSignal.set(remaining);

  if (activeFileId() === fileId) {
    const projectMatches = remaining.filter((f) => f.projectId === target.projectId);
    setActiveFileId(
      projectMatches.length > 0
        ? projectMatches[projectMatches.length - 1].id
        : null,
    );
  }
}

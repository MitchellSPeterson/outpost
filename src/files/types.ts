export interface FileTreeEntry {
  name: string;
  path: string;
  kind: "dir" | "file";
  hidden: boolean;
}

export interface DirectoryCacheEntry {
  loading: boolean;
  error: string | null;
  entries: FileTreeEntry[];
}

export interface OpenRemoteFile {
  id: string;
  projectId: string;
  machineId: string;
  path: string;
  name: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
  binary: boolean;
  loading: boolean;
  error: string | null;
}

export interface ProjectFilesState {
  directories: Record<string, DirectoryCacheEntry>;
  expandedDirs: string[];
  showHidden: boolean;
  filterQuery: string;
}

import { effect, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import type { DirectoryCacheEntry, FileTreeEntry } from "../../files/types";
import {
  activeOpenFile,
  openRemoteFile,
  preloadProjectFiles,
  projectFilesState,
  refreshFileExplorer,
  setFileFilter,
  toggleDirectory,
  toggleShowHiddenFiles,
} from "../../store/files";
import { gitStateForProject } from "../../store/git";
import {
  gitSidebarOpen,
  machineById,
  rightSidebarTab,
  selectedProject,
  toggleGitSidebar,
} from "../../store/workspace";
import { Badge, type BadgeTone } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icons";

type VisibleTreeRow =
  | {
      kind: "entry";
      key: string;
      depth: number;
      entry: FileTreeEntry;
      expanded: boolean;
    }
  | {
      kind: "status";
      key: string;
      depth: number;
      text: string;
      isError: boolean;
    };

const CODE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "mjs",
  "cjs",
  "rs",
  "py",
  "go",
  "java",
  "kt",
  "c",
  "h",
  "cpp",
  "hpp",
  "cs",
  "rb",
  "php",
  "swift",
  "sh",
  "bash",
  "zsh",
  "ps1",
  "sql",
  "json",
  "yaml",
  "yml",
  "toml",
  "xml",
  "html",
  "css",
  "scss",
  "sql",
  "vue",
  "svelte",
]);

function isCodeFile(name: string): boolean {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return false;
  return CODE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase());
}

function collectVisibleRows(
  directories: Record<string, DirectoryCacheEntry>,
  expandedSet: Set<string>,
  showHidden: boolean,
  filterQuery: string,
  dirPath: string,
  depth: number,
): VisibleTreeRow[] {
  const dirCache = directories[dirPath];
  if (!dirCache) return [];

  const q = filterQuery.trim().toLowerCase();
  const rows: VisibleTreeRow[] = [];

  for (const entry of dirCache.entries) {
    if (!showHidden && entry.hidden) continue;

    if (entry.kind === "file") {
      if (
        q &&
        !entry.name.toLowerCase().includes(q) &&
        !entry.path.toLowerCase().includes(q)
      ) {
        continue;
      }
      rows.push({
        kind: "entry",
        key: `file:${entry.path}`,
        depth,
        entry,
        expanded: false,
      });
      continue;
    }

    const expanded = expandedSet.has(entry.path);
    const selfMatches =
      !q ||
      entry.name.toLowerCase().includes(q) ||
      entry.path.toLowerCase().includes(q);
    const subCache = directories[entry.path];
    const traverseChildren = expanded || (Boolean(q) && Boolean(subCache));

    let childRows: VisibleTreeRow[] = [];
    if (traverseChildren) {
      if (!subCache || (subCache.loading && subCache.entries.length === 0)) {
        if (!q) {
          childRows = [
            {
              kind: "status",
              key: `loading:${entry.path}`,
              depth: depth + 1,
              text: "Loading...",
              isError: false,
            },
          ];
        }
      } else if (subCache.error) {
        if (!q) {
          childRows = [
            {
              kind: "status",
              key: `error:${entry.path}`,
              depth: depth + 1,
              text: subCache.error,
              isError: true,
            },
          ];
        }
      } else {
        childRows = collectVisibleRows(
          directories,
          expandedSet,
          showHidden,
          q && selfMatches ? "" : filterQuery,
          entry.path,
          depth + 1,
        );
        if (childRows.length === 0 && !q) {
          childRows = [
            {
              kind: "status",
              key: `empty:${entry.path}`,
              depth: depth + 1,
              text: "Empty folder",
              isError: false,
            },
          ];
        }
      }
    }

    if (q && !selfMatches && childRows.length === 0) {
      continue;
    }

    rows.push({
      kind: "entry",
      key: `dir:${entry.path}`,
      depth,
      entry,
      expanded: expanded || childRows.length > 0,
    });
    rows.push(...childRows);
  }

  return rows;
}

function fileGitBadgeTone(code: string): BadgeTone {
  switch (code) {
    case "A":
    case "?":
      return "connected";
    case "D":
      return "error";
    case "U":
      return "connecting";
    default:
      return "neutral";
  }
}

export function FileExplorerSidebar() {
  let lastAutoLoadedKey: string | null = null;
  effect(() => {
    const open = gitSidebarOpen();
    const tab = rightSidebarTab();
    const project = selectedProject();
    if (!open || tab !== "files" || !project) return;
    const key = `${project.id}:${project.machineId}:${project.folderPath}`;
    if (key === lastAutoLoadedKey) return;
    lastAutoLoadedKey = key;
    void preloadProjectFiles(project.id);
  });

  const project = () => selectedProject();
  const machine = () => machineById(project()?.machineId);
  const filesState = () => projectFilesState(project()?.id);
  const rootDir = () => filesState().directories[""];

  const gitStatusMap = () => {
    const out = new Map<string, string>();
    const snap = gitStateForProject(project()?.id).snapshot;
    if (!snap) return out;
    for (const file of snap.files) {
      const code = file.conflicted
        ? "U"
        : file.untracked
          ? "?"
          : file.worktreeStatus !== "."
            ? file.worktreeStatus
            : file.indexStatus;
      out.set(file.path, code);
    }
    return out;
  };

  const rows = () => {
    const state = filesState();
    return collectVisibleRows(
      state.directories,
      new Set(state.expandedDirs),
      state.showHidden,
      state.filterQuery,
      "",
      0,
    );
  };

  return (
    <View testID="file-explorer-root" class="flex-1 bg-sidebar">
      <If when={project()}>
        {(proj) => (
          <View class="flex-1">
            {/* Explorer Header */}
            <View class="flex-row items-center justify-between gap-2 border-b border-sidebar-border px-3 py-2">
              <View class="flex-1 flex-row items-center gap-1.5">
                <Icon name="folder" size={14} tone="foreground" />
                <View class="flex-1 gap-0">
                  <Text class="text-xs font-semibold text-sidebar-foreground">
                    Files
                  </Text>
                  <Text class="truncate font-mono text-[10px] text-muted-foreground">
                    {proj().folderPath}
                  </Text>
                </View>
              </View>

              <View class="flex-row items-center gap-0.5">
                <Button
                  testID="files-hidden-toggle-btn"
                  variant={filesState().showHidden ? "secondary" : "ghost"}
                  size="xs"
                  label=".*"
                  accessibilityLabel="Toggle hidden dotfiles"
                  onPress={() => toggleShowHiddenFiles(proj().id)}
                />
                <Button
                  testID="files-refresh-btn"
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Refresh file explorer"
                  disabled={Boolean(rootDir()?.loading)}
                  onPress={() => void refreshFileExplorer(proj().id)}
                  class="size-6"
                >
                  <Icon name="refresh" size={13} tone="muted-foreground" />
                </Button>
                <Button
                  testID="files-close-btn"
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Close right sidebar"
                  onPress={toggleGitSidebar}
                  class="size-6"
                >
                  <Icon name="x" size={13} tone="muted-foreground" />
                </Button>
              </View>
            </View>

            {/* Filter Input */}
            <View class="flex-row items-center gap-1.5 border-b border-sidebar-border bg-card px-2.5 py-1.5">
              <Input
                testID="files-filter-input"
                value={filesState().filterQuery}
                onChange={({ value }) => setFileFilter(proj().id, value)}
                placeholder="Filter files..."
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Filter files"
                class="h-7 flex-1 rounded-(--radius-control) border border-input bg-surface-inset px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring"
              />
              <If when={filesState().filterQuery}>
                <Button
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Clear filter"
                  onPress={() => setFileFilter(proj().id, "")}
                  class="size-6"
                >
                  <Icon name="x" size={11} tone="muted-foreground" />
                </Button>
              </If>
            </View>

            {/* Root Error / Loading / Tree */}
            <If
              when={!rootDir()?.error}
              else={
                <View class="flex-1 items-center justify-center gap-2 p-5">
                  <Text class="text-center text-xs font-medium text-status-error">
                    {rootDir()!.error}
                  </Text>
                  <Button
                    variant="secondary"
                    size="sm"
                    label="Retry"
                    onPress={() => void preloadProjectFiles(proj().id, { force: true })}
                  />
                </View>
              }
            >
              <If
                when={!rootDir()?.loading || rows().length > 0}
                else={
                  <View class="flex-1 items-center justify-center p-5">
                    <Text class="text-xs text-muted-foreground">
                      Loading files from {machine()?.name ?? proj().machineId}...
                    </Text>
                  </View>
                }
              >
                <If
                  when={rows().length > 0}
                  else={
                    <View class="flex-1 items-center justify-center gap-2 p-5">
                      <Text class="text-center text-xs text-muted-foreground">
                        {filesState().filterQuery
                          ? "No matching loaded files."
                          : "This folder is empty."}
                      </Text>
                    </View>
                  }
                >
                  <Scroll class="flex-1" contentClass="py-1.5">
                    <Each of={rows()} key={(r) => r.key}>
                      {(row) => {
                        const paddingLeft = () => 8 + row().depth * 14;
                        if (row().kind === "status") {
                          const statusRow = row() as Extract<VisibleTreeRow, { kind: "status" }>;
                          return (
                            <View style={{ paddingLeft: paddingLeft(), paddingRight: 8, paddingVertical: 3 }}>
                              <Text
                                class="text-[11px]"
                                classList={{
                                  "text-status-error": statusRow.isError,
                                  "text-muted-foreground": !statusRow.isError,
                                }}
                              >
                                {statusRow.text}
                              </Text>
                            </View>
                          );
                        }

                        const entryRow = () =>
                          row() as Extract<VisibleTreeRow, { kind: "entry" }>;
                        const entry = () => entryRow().entry;
                        const isDir = () => entry().kind === "dir";
                        const isActiveFile = () =>
                          !isDir() && activeOpenFile()?.path === entry().path;
                        const gitCode = () =>
                          isDir() ? undefined : gitStatusMap().get(entry().path);

                        return (
                          <Button
                            testID={
                              isDir()
                                ? `file-tree-dir-${entry().path}`
                                : `file-tree-file-${entry().path}`
                            }
                            variant="ghost"
                            onPress={() => {
                              if (isDir()) {
                                toggleDirectory(proj().id, entry().path);
                              } else {
                                void openRemoteFile(proj().id, entry());
                              }
                            }}
                            style={{ paddingLeft: paddingLeft(), paddingRight: 8 }}
                            class="h-7 w-full justify-start rounded-none hover:bg-hover"
                            classList={{ "bg-sidebar-accent": isActiveFile() }}
                          >
                            <View class="flex-1 flex-row items-center gap-1.5">
                              <If
                                when={isDir()}
                                else={<View class="w-3" />}
                              >
                                <Icon
                                  name={entryRow().expanded ? "chevron-down" : "chevron-right"}
                                  size={11}
                                  tone="muted-foreground"
                                />
                              </If>
                              <Icon
                                name={
                                  isDir()
                                    ? entryRow().expanded
                                      ? "folder-open"
                                      : "folder"
                                    : isCodeFile(entry().name)
                                      ? "file-code"
                                      : "file-text"
                                }
                                size={13}
                                tone={
                                  isDir()
                                    ? "ai-accent"
                                    : isActiveFile()
                                      ? "foreground"
                                      : "muted-foreground"
                                }
                              />
                              <Text
                                class="flex-1 truncate text-xs text-sidebar-foreground"
                                classList={{ "font-medium": isActiveFile() }}
                              >
                                {entry().name}
                              </Text>
                              <If when={gitCode()}>
                                {(code) => (
                                  <Badge label={code()} tone={fileGitBadgeTone(code())} />
                                )}
                              </If>
                            </View>
                          </Button>
                        );
                      }}
                    </Each>
                  </Scroll>
                </If>
              </If>
            </If>
          </View>
        )}
      </If>
    </View>
  );
}

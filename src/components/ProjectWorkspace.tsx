import { Scroll, Text, View } from "nsh";
import {
  type Machine,
  parseMachineTarget,
  type SavedFolder,
  sortFolders,
} from "../store/types";
import {
  actionError,
  activeFileId,
  activeSessionId,
  activeWorkspaceTab,
  buildPreviewForMachine,
  clearActionError,
  closeSession,
  gitSidebarOpen,
  machineById,
  openExternalConsoleSession,
  openRightSidebarTab,
  openSshSession,
  rightSidebarTab,
  selectedMachine,
  selectedProject,
  selectSession,
  sessions,
  setWorkspaceTab,
} from "../store/workspace";
import {
  activeOpenFile,
  closeOpenFile,
  openFiles,
  selectOpenFile,
} from "../store/files";
import { gitStateForProject } from "../store/git";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icons";
import { SegmentedControl } from "../ui/SegmentedControl";
import { ChatPlaceholder } from "./ChatPlaceholder";
import { CodeViewerPane } from "./files/CodeViewerPane";
import { MachineOverview } from "./MachineOverview";
import { TerminalPane } from "./TerminalPane";

const WORKSPACE_TABS = [
  { value: "terminal", label: "Terminal", testID: "tab-terminal" },
  { value: "chat", label: "AI Chat", testID: "tab-chat" },
] as const;

export function ProjectWorkspace(props: {
  onNewProject: (machineId?: string, folderPath?: string, folderLabel?: string) => void;
  onAddMachine: () => void;
  onEditMachine: (machine: Machine) => void;
  onAddFolder: (machine: Machine) => void;
  onEditFolder: (machine: Machine, folder: SavedFolder) => void;
}) {
  const project = () => selectedProject();
  const machine = () => {
    const p = project();
    if (p) return machineById(p.machineId);
    return selectedMachine();
  };

  const openCurrentSsh = () => {
    const p = project();
    if (p) {
      void openSshSession({
        machineId: p.machineId,
        folderPath: p.folderPath,
        folderLabel: p.folderLabel,
        projectId: p.id,
      });
      return;
    }
    const m = machine();
    if (m) {
      void openSshSession({ machineId: m.id });
    }
  };

  return (
    <View class="flex-1 bg-background">
      {/* Workspace Header */}
      <View class="flex-row items-center justify-between gap-3 border-b border-border bg-card px-4 py-2">
        <View class="flex-1 flex-row items-center gap-2">
          <If
            when={project()}
            else={
              <If
                when={machine()}
                else={
                  <Text class="text-sm font-semibold text-foreground">
                    Workspace
                  </Text>
                }
              >
                {(m) => (
                  <View class="flex-row items-center gap-2">
                    <Icon name="server" size={14} tone="foreground" />
                    <Text class="text-sm font-semibold text-foreground">
                      {m().name}
                    </Text>
                    <Text class="font-mono text-xs text-muted-foreground">
                      {parseMachineTarget(m()).target}
                    </Text>
                  </View>
                )}
              </If>
            }
          >
            {(p) => (
              <View class="flex-row items-center gap-2">
                <Icon name="layers" size={14} tone="foreground" />
                <Text class="text-sm font-semibold text-foreground">
                  {p().name}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  {machine()?.name ?? p().machineId} · {p().folderPath}
                </Text>
              </View>
            )}
          </If>
        </View>

        <View class="flex-row items-center gap-2">
          <If when={machine()}>
            <Button
              testID="workspace-new-ssh-btn"
              variant="secondary"
              size="sm"
              onPress={openCurrentSsh}
            >
              <Icon name="plus" size={12} tone="foreground" />
              <Text class="text-xs font-medium text-foreground">New SSH</Text>
            </Button>
          </If>
          <If when={project()}>
            {(p) => {
              const gitSnap = () => gitStateForProject(p().id).snapshot;
              const label = () => {
                const snap = gitSnap();
                if (!snap || !snap.isRepo) return "Git";
                const dirty = snap.files.length;
                return dirty > 0 ? `${snap.branch} (${dirty})` : snap.branch;
              };
              return (
                <View class="flex-row items-center gap-1.5">
                  <Button
                    testID="workspace-git-toggle-btn"
                    variant={
                      gitSidebarOpen() && rightSidebarTab() === "git"
                        ? "secondary"
                        : "ghost"
                    }
                    size="sm"
                    accessibilityLabel="Toggle Git panel"
                    onPress={() => openRightSidebarTab("git")}
                  >
                    <Icon name="git-branch" size={12} tone="foreground" />
                    <Text class="text-xs font-medium text-foreground">
                      {label()}
                    </Text>
                  </Button>
                  <Button
                    testID="workspace-files-toggle-btn"
                    variant={
                      gitSidebarOpen() && rightSidebarTab() === "files"
                        ? "secondary"
                        : "ghost"
                    }
                    size="sm"
                    accessibilityLabel="Toggle Files panel"
                    onPress={() => openRightSidebarTab("files")}
                  >
                    <Icon name="folder" size={12} tone="foreground" />
                    <Text class="text-xs font-medium text-foreground">
                      Files
                    </Text>
                  </Button>
                </View>
              );
            }}
          </If>
          <SegmentedControl
            options={WORKSPACE_TABS}
            value={activeWorkspaceTab()}
            onChange={setWorkspaceTab}
            accessibilityLabel="Workspace mode"
          />
        </View>
      </View>

      {/* Action error banner if any */}
      <If when={actionError()}>
        {(err) => (
          <View class="flex-row items-center justify-between border-b border-border bg-status-error-tint px-4 py-2">
            <View class="flex-row items-center gap-2">
              <Icon name="alert" size={14} tone="status-error" />
              <Text class="text-xs font-medium text-status-error">{err()}</Text>
            </View>
            <Button
              variant="ghost"
              size="xs"
              label="Dismiss"
              onPress={clearActionError}
            />
          </View>
        )}
      </If>

      {/* Terminal vs AI Chat views */}
      <If
        when={activeWorkspaceTab() === "terminal"}
        else={<ChatPlaceholder onNewProject={() => props.onNewProject()} />}
      >
        <View class="flex-1">
          {/* Open Session & File Tabs Strip */}
          <If when={sessions().length > 0 || openFiles().length > 0}>
            <View class="flex-row items-center border-b border-border bg-surface-inset px-2 py-1">
              <Scroll horizontal class="flex-1" contentClass="flex-row items-center gap-1">
                <Each of={sessions()} key={(s) => s.id}>
                  {(sess) => {
                    const isActive = () =>
                      activeSessionId() === sess().id && !activeFileId();
                    return (
                      <View
                        class="flex-row items-center gap-1 rounded-(--radius-control) border px-2 py-1"
                        classList={{
                          "border-border bg-card": isActive(),
                          "border-transparent bg-transparent hover:bg-hover": !isActive(),
                        }}
                      >
                        <Button
                          testID={`tab-session-${sess().id}`}
                          variant="ghost"
                          onPress={() => selectSession(sess().id)}
                          class="h-auto px-0.5 py-0 hover:bg-transparent active:bg-transparent"
                        >
                          <View class="flex-row items-center gap-1.5">
                            <View
                              class="size-1.5 rounded-full"
                              classList={{
                                "bg-status-connected": sess().status === "connected",
                                "bg-status-connecting": sess().status === "connecting",
                                "bg-status-error": sess().status === "error",
                                "bg-status-idle": sess().status === "exited",
                              }}
                            />
                            <Text
                              class="text-xs"
                              classList={{
                                "font-medium text-foreground": isActive(),
                                "text-muted-foreground": !isActive(),
                              }}
                            >
                              {sess().remoteTitle || sess().title}
                            </Text>
                          </View>
                        </Button>
                        <Button
                          testID={`close-session-${sess().id}`}
                          variant="ghost"
                          size="icon"
                          accessibilityLabel={`Close ${sess().title}`}
                          onPress={() => closeSession(sess().id)}
                          class="size-4"
                        >
                          <Icon name="x" size={10} tone="muted-foreground" />
                        </Button>
                      </View>
                    );
                  }}
                </Each>

                <Each of={openFiles()} key={(f) => f.id}>
                  {(file) => {
                    const isActive = () => activeFileId() === file().id;
                    return (
                      <View
                        class="flex-row items-center gap-1 rounded-(--radius-control) border px-2 py-1"
                        classList={{
                          "border-border bg-card": isActive(),
                          "border-transparent bg-transparent hover:bg-hover": !isActive(),
                        }}
                      >
                        <Button
                          testID={`tab-file-${file().id}`}
                          variant="ghost"
                          onPress={() => selectOpenFile(file().id)}
                          class="h-auto px-0.5 py-0 hover:bg-transparent active:bg-transparent"
                        >
                          <View class="flex-row items-center gap-1.5">
                            <Icon
                              name="file-code"
                              size={11}
                              tone={isActive() ? "ai-accent" : "muted-foreground"}
                            />
                            <Text
                              class="text-xs"
                              classList={{
                                "font-medium text-foreground": isActive(),
                                "text-muted-foreground": !isActive(),
                              }}
                            >
                              {file().name}
                            </Text>
                          </View>
                        </Button>
                        <Button
                          testID={`close-file-${file().id}`}
                          variant="ghost"
                          size="icon"
                          accessibilityLabel={`Close ${file().name}`}
                          onPress={() => closeOpenFile(file().id)}
                          class="size-4"
                        >
                          <Icon name="x" size={10} tone="muted-foreground" />
                        </Button>
                      </View>
                    );
                  }}
                </Each>
              </Scroll>
            </View>
          </If>

          {/* Stacked Terminal + Code Viewer + Fallback Overviews */}
          <View class="relative flex-1 overflow-hidden">
            {/* Keep all live <Terminal> nodes mounted so scrollback and PTY geometry persist across tab switches */}
            <Each of={sessions()} key={(s) => s.id}>
              {(sess) => (
                <TerminalPane
                  session={sess()}
                  visible={activeSessionId() === sess().id && !activeFileId()}
                />
              )}
            </Each>

            {/* Open remote code viewer overlay */}
            <If when={activeOpenFile()}>
              {(file) => <CodeViewerPane file={file()} />}
            </If>

            {/* Shown when no active session or file tab is selected */}
            <If when={!activeSessionId() && !activeFileId()}>
              <View class="absolute inset-0 z-20 bg-background">
                <If
                  when={project()}
                  else={
                    <If
                      when={machine()}
                      else={
                        <EmptyState
                          icon="server"
                          title="Choose a pre-defined machine or project"
                          description="Select a Project or Machine in the sidebar, or add your first pre-defined SSH host."
                          actionLabel="Add Machine"
                          onAction={props.onAddMachine}
                        />
                      }
                    >
                      {(m) => (
                        <MachineOverview
                          machine={m()}
                          onEditMachine={props.onEditMachine}
                          onAddFolder={props.onAddFolder}
                          onEditFolder={props.onEditFolder}
                          onCreateProject={(mid, path, label) =>
                            props.onNewProject(mid, path, label)
                          }
                        />
                      )}
                    </If>
                  }
                >
                  {(proj) => {
                    const boundMachine = () => machineById(proj().machineId);
                    const target = () =>
                      boundMachine() ? parseMachineTarget(boundMachine()!) : null;
                    const otherFolders = () =>
                      boundMachine()
                        ? sortFolders(boundMachine()!.savedFolders).filter(
                            (f) => f.path !== proj().folderPath,
                          )
                        : [];

                    return (
                      <Scroll class="flex-1 bg-background" contentClass="p-6 gap-5">
                        <View class="w-full max-w-[820px] self-center gap-5">
                          <View class="gap-4 rounded-(--radius-card) border border-border bg-card p-5">
                            <View class="flex-row items-start justify-between gap-4">
                              <View class="flex-1 gap-1.5">
                                <View class="flex-row items-center gap-2">
                                  <Icon name="layers" size={16} tone="foreground" />
                                  <Text class="text-base font-semibold text-foreground">
                                    {proj().name}
                                  </Text>
                                  <If when={target()}>
                                    {(t) => (
                                      <Badge
                                        label={
                                          t().source === "default"
                                            ? "SSH user: default (~/.ssh/config)"
                                            : `SSH user: ${t().user}`
                                        }
                                        tone={
                                          t().source === "default"
                                            ? "connected"
                                            : "neutral"
                                        }
                                      />
                                    )}
                                  </If>
                                </View>
                                <Text class="text-xs text-muted-foreground">
                                  Machine: {boundMachine()?.name ?? proj().machineId} (
                                  {target()?.target ?? proj().machineId})
                                </Text>
                                <Text class="font-mono text-xs text-foreground">
                                  Folder: {proj().folderPath}
                                </Text>
                              </View>

                              <View class="flex-row items-center gap-2">
                                <Button
                                  testID="open-project-ssh-btn"
                                  variant="primary"
                                  size="md"
                                  onPress={() =>
                                    void openSshSession({
                                      machineId: proj().machineId,
                                      folderPath: proj().folderPath,
                                      folderLabel: proj().folderLabel,
                                      projectId: proj().id,
                                    })
                                  }
                                >
                                  <Icon
                                    name="terminal"
                                    size={14}
                                    tone="primary-foreground"
                                  />
                                  <Text class="text-sm font-medium text-primary-foreground">
                                    Open SSH Terminal
                                  </Text>
                                </Button>
                                <Button
                                  testID="open-project-console-btn"
                                  variant="secondary"
                                  size="md"
                                  onPress={() =>
                                    void openExternalConsoleSession({
                                      machineId: proj().machineId,
                                      folderPath: proj().folderPath,
                                      folderLabel: proj().folderLabel,
                                    })
                                  }
                                >
                                  <Icon
                                    name="external-link"
                                    size={14}
                                    tone="foreground"
                                  />
                                  <Text class="text-sm font-medium text-foreground">
                                    Open in Console
                                  </Text>
                                </Button>
                              </View>
                            </View>

                            <If when={boundMachine()}>
                              {(bm) => (
                                <View class="rounded-(--radius-control) border border-border bg-muted px-3 py-2">
                                  <Text class="font-mono text-xs text-muted-foreground">
                                    {buildPreviewForMachine(bm(), proj().folderPath)}
                                  </Text>
                                </View>
                              )}
                            </If>
                          </View>

                          <If when={otherFolders().length > 0}>
                            <View class="gap-2.5">
                              <Text class="text-xs font-semibold tracking-wide text-muted-foreground">
                                OTHER SAVED FOLDERS ON {boundMachine()?.name.toUpperCase()}
                              </Text>
                              <View class="gap-2">
                                <Each of={otherFolders()} key={(f) => f.id}>
                                  {(folder) => (
                                    <View class="flex-row items-center justify-between rounded-(--radius-card) border border-border bg-card px-4 py-2.5">
                                      <View class="gap-0.5">
                                        <Text class="text-xs font-medium text-foreground">
                                          {folder().label}
                                        </Text>
                                        <Text class="font-mono text-[11px] text-muted-foreground">
                                          {folder().path}
                                        </Text>
                                      </View>
                                      <Button
                                        variant="secondary"
                                        size="xs"
                                        label="SSH Here"
                                        onPress={() =>
                                          void openSshSession({
                                            machineId: proj().machineId,
                                            folderPath: folder().path,
                                            folderLabel: folder().label,
                                            projectId: proj().id,
                                          })
                                        }
                                      />
                                    </View>
                                  )}
                                </Each>
                              </View>
                            </View>
                          </If>
                        </View>
                      </Scroll>
                    );
                  }}
                </If>
              </View>
            </If>
          </View>
        </View>
      </If>
    </View>
  );
}

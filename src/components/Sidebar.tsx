import { Scroll, Text, View } from "nsh";
import { AlertDialog } from "nsh/base";
import {
  type Machine,
  parseMachineTarget,
  type Project,
  type SavedFolder,
  sortFolders,
} from "../store/types";
import {
  activeSessionId,
  appearance,
  closeSession,
  deleteMachine,
  deleteProject,
  deleteSavedFolder,
  expandedMachineIds,
  expandedProjectIds,
  machines,
  machinesLocked,
  machinesSectionOpen,
  openSshSession,
  projects,
  projectsSectionOpen,
  selectedMachineId,
  selectedProjectId,
  selectMachine,
  selectProject,
  selectSession,
  sessionsForProject,
  setAppearance,
  sshBinaryPath,
  toggleMachineExpanded,
  toggleMachinesSection,
  togglePinFolder,
  toggleProjectExpanded,
  toggleProjectsSection,
} from "../store/workspace";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icons";

function SectionToggleHeader(props: {
  testID: string;
  label: string;
  title: string;
  count: number;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      testID={props.testID}
      variant="ghost"
      accessibilityLabel={props.label}
      onPress={props.onToggle}
      class="h-6 flex-1 justify-start gap-1.5 px-1"
    >
      <Icon
        name={props.open ? "chevron-down" : "chevron-right"}
        size={12}
        tone="muted-foreground"
      />
      <Text class="text-[11px] font-semibold tracking-wider text-muted-foreground">
        {props.title}
      </Text>
      <Text class="text-[10px] text-muted-foreground">
        {String(props.count)}
      </Text>
    </Button>
  );
}

export function Sidebar(props: {
  onNewProject: (machineId?: string, folderPath?: string, folderLabel?: string) => void;
  onEditProject: (project: Project) => void;
  onAddMachine: () => void;
  onEditMachine: (machine: Machine) => void;
  onImportSsh: () => void;
  onAddFolder: (machine: Machine) => void;
  onEditFolder: (machine: Machine, folder: SavedFolder) => void;
}) {
  const confirmDeleteProject = async (project: Project) => {
    const { action } = await AlertDialog.show({
      title: `Delete project "${project.name}"?`,
      description: "Active terminal sessions for this project will close.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "delete", label: "Delete", role: "destructive" },
      ],
    });
    if (action === "delete") deleteProject(project.id);
  };

  const confirmDeleteMachine = async (machine: Machine) => {
    const { action } = await AlertDialog.show({
      title: `Remove machine "${machine.name}"?`,
      description:
        "This removes the machine, its saved folders, and any projects bound to it.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "delete", label: "Remove", role: "destructive" },
      ],
    });
    if (action === "delete") deleteMachine(machine.id);
  };

  const confirmDeleteFolder = async (machine: Machine, folder: SavedFolder) => {
    const { action } = await AlertDialog.show({
      title: `Delete saved folder "${folder.label}"?`,
      description: `Removes ${folder.path} from ${machine.name}.`,
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "delete", label: "Delete", role: "destructive" },
      ],
    });
    if (action === "delete") deleteSavedFolder(machine.id, folder.id);
  };

  const statusDotClass = (status: string) => {
    switch (status) {
      case "connected":
        return "bg-status-connected";
      case "connecting":
        return "bg-status-connecting";
      case "error":
        return "bg-status-error";
      default:
        return "bg-status-idle";
    }
  };

  return (
    <View class="flex-1 border-r border-sidebar-border bg-sidebar">
      <Scroll class="flex-1" contentClass="p-2.5 gap-4">
        {/* Projects Section (T3/Codex style) */}
        <View class="gap-1.5">
          <View class="flex-row items-center justify-between px-1.5">
            <SectionToggleHeader
              testID="toggle-projects-section"
              label="Toggle Projects section"
              title="PROJECTS"
              count={projects().length}
              open={projectsSectionOpen()}
              onToggle={toggleProjectsSection}
            />
            <Button
              testID="new-project-btn"
              variant="ghost"
              size="icon"
              accessibilityLabel="New project"
              onPress={() => props.onNewProject()}
            >
              <Icon name="plus" size={13} tone="muted-foreground" />
            </Button>
          </View>

          <If when={projectsSectionOpen()}>
            <If
              when={projects().length > 0}
              else={
                <View class="rounded-(--radius-control) border border-dashed border-sidebar-border px-2.5 py-2.5">
                  <Text class="text-xs text-muted-foreground">
                    No projects yet. Bind a machine and folder to organize SSH and AI chat.
                  </Text>
                </View>
              }
            >
              <View class="gap-1">
                <Each of={projects()} key={(p) => p.id}>
                  {(proj) => {
                    const isExpanded = () => expandedProjectIds().includes(proj().id);
                    const isSelected = () =>
                      selectedProjectId() === proj().id && !activeSessionId();
                    const boundMachine = () =>
                      machines().find((m) => m.id === proj().machineId);
                    const projSessions = () => sessionsForProject(proj().id);

                    return (
                      <View class="gap-0.5">
                        <View
                          class="group flex-row items-center gap-1 rounded-(--radius-control) px-1.5 py-1 hover:bg-hover"
                          classList={{ "bg-sidebar-accent": isSelected() }}
                        >
                          <Button
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`Toggle ${proj().name}`}
                            onPress={() => toggleProjectExpanded(proj().id)}
                            class="size-5"
                          >
                            <Icon
                              name={isExpanded() ? "chevron-down" : "chevron-right"}
                              size={12}
                              tone="muted-foreground"
                            />
                          </Button>

                          <Button
                            testID={`project-row-${proj().id}`}
                            variant="ghost"
                            onPress={() => selectProject(proj().id)}
                            class="h-auto flex-1 justify-start px-1 py-0.5 hover:bg-transparent active:bg-transparent"
                          >
                            <View class="flex-1 gap-0.5">
                              <View class="flex-row items-center gap-1.5">
                                <Icon name="layers" size={12} tone="foreground" />
                                <Text class="flex-1 truncate text-xs font-medium text-sidebar-foreground">
                                  {proj().name}
                                </Text>
                              </View>
                              <Text class="truncate text-[11px] text-muted-foreground">
                                {boundMachine()?.name ?? "Unknown"} · {proj().folderPath}
                              </Text>
                            </View>
                          </Button>

                          <Button
                            testID={`project-ssh-${proj().id}`}
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`Open SSH session for ${proj().name}`}
                            onPress={() =>
                              openSshSession({
                                machineId: proj().machineId,
                                folderPath: proj().folderPath,
                                folderLabel: proj().folderLabel,
                                projectId: proj().id,
                              })
                            }
                            class="size-6"
                          >
                            <Icon name="play" size={11} tone="foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`Edit ${proj().name}`}
                            onPress={() => props.onEditProject(proj())}
                            class="size-6"
                          >
                            <Icon name="edit" size={11} tone="muted-foreground" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`Delete ${proj().name}`}
                            onPress={() => void confirmDeleteProject(proj())}
                            class="size-6"
                          >
                            <Icon name="trash" size={11} tone="muted-foreground" />
                          </Button>
                        </View>

                        <If when={isExpanded() && projSessions().length > 0}>
                          <View class="ml-5 gap-0.5 border-l border-sidebar-border pl-2">
                            <Each of={projSessions()} key={(s) => s.id}>
                              {(sess) => {
                                const active = () => activeSessionId() === sess().id;
                                return (
                                  <View
                                    class="flex-row items-center gap-1 rounded-(--radius-control) px-1.5 py-1 hover:bg-hover"
                                    classList={{ "bg-sidebar-accent": active() }}
                                  >
                                    <Button
                                      testID={`session-row-${sess().id}`}
                                      variant="ghost"
                                      onPress={() => selectSession(sess().id)}
                                      class="h-auto flex-1 justify-start px-1 py-0.5 hover:bg-transparent active:bg-transparent"
                                    >
                                      <View class="flex-1 flex-row items-center gap-1.5">
                                        <View
                                          class={`size-1.5 rounded-full ${statusDotClass(sess().status)}`}
                                        />
                                        <Text class="flex-1 truncate text-xs text-sidebar-foreground">
                                          {sess().remoteTitle || sess().title}
                                        </Text>
                                      </View>
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      accessibilityLabel={`Close session ${sess().title}`}
                                      onPress={() => closeSession(sess().id)}
                                      class="size-5"
                                    >
                                      <Icon name="x" size={11} tone="muted-foreground" />
                                    </Button>
                                  </View>
                                );
                              }}
                            </Each>
                          </View>
                        </If>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </If>
          </If>
        </View>

        {/* Pre-defined Machines & Saved Folders */}
        <View class="gap-1.5">
          <View class="flex-row items-center justify-between px-1.5">
            <SectionToggleHeader
              testID="toggle-machines-section"
              label="Toggle Machines section"
              title="MACHINES"
              count={machines().length}
              open={machinesSectionOpen()}
              onToggle={toggleMachinesSection}
            />
            <If
              when={!machinesLocked()}
              else={<Badge label="Locked" tone="neutral" />}
            >
              <View class="flex-row items-center gap-0.5">
                <Button
                  testID="import-ssh-btn"
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Import from ~/.ssh/config"
                  onPress={props.onImportSsh}
                >
                  <Icon name="download" size={13} tone="muted-foreground" />
                </Button>
                <Button
                  testID="add-machine-btn"
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Add pre-defined machine"
                  onPress={props.onAddMachine}
                >
                  <Icon name="plus" size={13} tone="muted-foreground" />
                </Button>
              </View>
            </If>
          </View>

          <If when={machinesSectionOpen()}>
            <If
              when={machines().length > 0}
              else={
                <View class="rounded-(--radius-control) border border-dashed border-sidebar-border px-2.5 py-2.5">
                  <Text class="text-xs text-muted-foreground">
                    No pre-defined machines yet. Add a machine or import ~/.ssh/config.
                  </Text>
                </View>
              }
            >
              <View class="gap-1">
                <Each of={machines()} key={(m) => m.id}>
                  {(machine) => {
                    const isExpanded = () => expandedMachineIds().includes(machine().id);
                    const isSelected = () =>
                      selectedMachineId() === machine().id &&
                      !selectedProjectId() &&
                      !activeSessionId();
                    const target = () => parseMachineTarget(machine());
                    const folders = () => sortFolders(machine().savedFolders);

                    return (
                      <View class="gap-0.5">
                        <View
                          class="flex-row items-center gap-1 rounded-(--radius-control) px-1.5 py-1 hover:bg-hover"
                          classList={{ "bg-sidebar-accent": isSelected() }}
                        >
                          <Button
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`Toggle ${machine().name}`}
                            onPress={() => toggleMachineExpanded(machine().id)}
                            class="size-5"
                          >
                            <Icon
                              name={isExpanded() ? "chevron-down" : "chevron-right"}
                              size={12}
                              tone="muted-foreground"
                            />
                          </Button>

                          <Button
                            testID={`machine-row-${machine().id}`}
                            variant="ghost"
                            onPress={() => selectMachine(machine().id)}
                            class="h-auto flex-1 justify-start px-1 py-0.5 hover:bg-transparent active:bg-transparent"
                          >
                            <View class="flex-1 gap-0.5">
                              <View class="flex-row items-center gap-1.5">
                                <Icon name="server" size={12} tone="foreground" />
                                <Text class="flex-1 truncate text-xs font-medium text-sidebar-foreground">
                                  {machine().name}
                                </Text>
                              </View>
                              <Text class="truncate text-[11px] text-muted-foreground">
                                {target().target}
                                {target().source === "default" ? " · default user" : ""}
                              </Text>
                            </View>
                          </Button>

                          <Button
                            testID={`machine-home-ssh-${machine().id}`}
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`SSH to ${machine().name}`}
                            onPress={() => openSshSession({ machineId: machine().id })}
                            class="size-6"
                          >
                            <Icon name="play" size={11} tone="foreground" />
                          </Button>
                          <Button
                            testID={`machine-add-folder-${machine().id}`}
                            variant="ghost"
                            size="icon"
                            accessibilityLabel={`Save folder on ${machine().name}`}
                            onPress={() => props.onAddFolder(machine())}
                            class="size-6"
                          >
                            <Icon name="folder-plus" size={12} tone="muted-foreground" />
                          </Button>
                          <If when={!machinesLocked()}>
                            <Button
                              variant="ghost"
                              size="icon"
                              accessibilityLabel={`Edit ${machine().name}`}
                              onPress={() => props.onEditMachine(machine())}
                              class="size-6"
                            >
                              <Icon name="edit" size={11} tone="muted-foreground" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              accessibilityLabel={`Remove ${machine().name}`}
                              onPress={() => void confirmDeleteMachine(machine())}
                              class="size-6"
                            >
                              <Icon name="trash" size={11} tone="muted-foreground" />
                            </Button>
                          </If>
                        </View>

                        <If when={isExpanded()}>
                          <View class="ml-5 gap-0.5 border-l border-sidebar-border pl-2">
                            <Button
                              variant="ghost"
                              onPress={() => openSshSession({ machineId: machine().id })}
                              class="h-7 justify-start px-1.5"
                            >
                              <View class="flex-1 flex-row items-center gap-1.5">
                                <Icon name="terminal" size={11} tone="muted-foreground" />
                                <Text class="text-xs text-muted-foreground">Home (~)</Text>
                              </View>
                            </Button>

                            <Each of={folders()} key={(f) => f.id}>
                              {(folder) => (
                                <View class="flex-row items-center gap-0.5 rounded-(--radius-control) px-1 py-0.5 hover:bg-hover">
                                  <Button
                                    testID={`folder-ssh-${folder().id}`}
                                    variant="ghost"
                                    onPress={() =>
                                      openSshSession({
                                        machineId: machine().id,
                                        folderPath: folder().path,
                                        folderLabel: folder().label,
                                      })
                                    }
                                    class="h-auto flex-1 justify-start px-1 py-0.5 hover:bg-transparent active:bg-transparent"
                                  >
                                    <View class="flex-1 gap-0">
                                      <View class="flex-row items-center gap-1.5">
                                        <Icon
                                          name="folder"
                                          size={11}
                                          tone={folder().pinned ? "ai-accent" : "muted-foreground"}
                                        />
                                        <Text class="flex-1 truncate text-xs text-sidebar-foreground">
                                          {folder().label}
                                        </Text>
                                      </View>
                                      <Text class="truncate text-[10px] text-muted-foreground">
                                        {folder().path}
                                      </Text>
                                    </View>
                                  </Button>

                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    accessibilityLabel={`Create project for ${folder().label}`}
                                    onPress={() =>
                                      props.onNewProject(
                                        machine().id,
                                        folder().path,
                                        folder().label,
                                      )
                                    }
                                    class="size-5"
                                  >
                                    <Icon name="layers" size={10} tone="muted-foreground" />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    accessibilityLabel={`Pin ${folder().label}`}
                                    onPress={() => togglePinFolder(machine().id, folder().id)}
                                    class="size-5"
                                  >
                                    <Icon
                                      name="pin"
                                      size={10}
                                      tone={folder().pinned ? "ai-accent" : "muted-foreground"}
                                    />
                                  </Button>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    accessibilityLabel={`Edit ${folder().label}`}
                                    onPress={() => props.onEditFolder(machine(), folder())}
                                    class="size-5"
                                  >
                                    <Icon name="edit" size={10} tone="muted-foreground" />
                                  </Button>
                                  <Button
                                    testID={`delete-folder-${folder().id}`}
                                    variant="ghost"
                                    size="icon"
                                    accessibilityLabel={`Delete ${folder().label}`}
                                    onPress={() => void confirmDeleteFolder(machine(), folder())}
                                    class="size-5"
                                  >
                                    <Icon name="trash" size={10} tone="muted-foreground" />
                                  </Button>
                                </View>
                              )}
                            </Each>
                          </View>
                        </If>
                      </View>
                    );
                  }}
                </Each>
              </View>
            </If>
          </If>
        </View>
      </Scroll>

      {/* Sidebar Footer */}
      <View class="flex-row items-center justify-between border-t border-sidebar-border px-3 py-2">
        <Badge
          dot
          label={sshBinaryPath() ? "OpenSSH ready" : "ssh not found"}
          tone={sshBinaryPath() ? "connected" : "error"}
        />
        <View class="flex-row items-center gap-0.5 rounded-(--radius-control) border border-sidebar-border bg-card p-0.5">
          <Button
            variant={appearance() === "system" ? "secondary" : "ghost"}
            size="icon"
            accessibilityLabel="System theme"
            onPress={() => setAppearance("system")}
            class="size-6"
          >
            <Icon name="monitor" size={12} tone="foreground" />
          </Button>
          <Button
            variant={appearance() === "light" ? "secondary" : "ghost"}
            size="icon"
            accessibilityLabel="Light theme"
            onPress={() => setAppearance("light")}
            class="size-6"
          >
            <Icon name="sun" size={12} tone="foreground" />
          </Button>
          <Button
            variant={appearance() === "dark" ? "secondary" : "ghost"}
            size="icon"
            accessibilityLabel="Dark theme"
            onPress={() => setAppearance("dark")}
            class="size-6"
          >
            <Icon name="moon" size={12} tone="foreground" />
          </Button>
        </View>
      </View>
    </View>
  );
}

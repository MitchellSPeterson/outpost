import { Scroll, Text, View } from "nsh";
import { AlertDialog } from "nsh/base";
import {
  type Machine,
  parseMachineTarget,
  type SavedFolder,
  sortFolders,
} from "../store/types";
import {
  buildPreviewForMachine,
  deleteMachine,
  deleteSavedFolder,
  machinesLocked,
  openExternalConsoleSession,
  openSshSession,
  togglePinFolder,
} from "../store/workspace";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icons";

export function MachineOverview(props: {
  machine: Machine;
  onEditMachine: (machine: Machine) => void;
  onAddFolder: (machine: Machine) => void;
  onEditFolder: (machine: Machine, folder: SavedFolder) => void;
  onCreateProject: (machineId: string, folderPath: string, folderLabel?: string) => void;
}) {
  const target = () => parseMachineTarget(props.machine);
  const folders = () => sortFolders(props.machine.savedFolders);

  const confirmDeleteMachine = async () => {
    const { action } = await AlertDialog.show({
      title: `Remove machine "${props.machine.name}"?`,
      description:
        "This removes the pre-defined machine, its saved folders, and any projects bound to it.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "delete", label: "Remove", role: "destructive" },
      ],
    });
    if (action === "delete") deleteMachine(props.machine.id);
  };

  return (
    <Scroll class="flex-1 bg-background" contentClass="p-6 gap-5">
      <View class="w-full max-w-[860px] self-center gap-5">
        {/* Machine Summary Card */}
        <View class="gap-4 rounded-(--radius-card) border border-border bg-card p-5">
          <View class="flex-row items-start justify-between gap-4">
            <View class="flex-1 gap-1">
              <View class="flex-row items-center gap-2">
                <Icon name="server" size={16} tone="foreground" />
                <Text class="text-base font-semibold text-foreground">
                  {props.machine.name}
                </Text>
                <Badge
                  label={
                    target().source === "default"
                      ? "SSH user: default (~/.ssh/config)"
                      : `SSH user: ${target().user}`
                  }
                  tone={target().source === "default" ? "connected" : "neutral"}
                />
                <If when={props.machine.port}>
                  <Badge label={`Port ${props.machine.port}`} tone="neutral" />
                </If>
              </View>
              <Text class="font-mono text-xs text-muted-foreground">
                {target().target}
                {props.machine.remoteShell ? `  ·  shell: ${props.machine.remoteShell}` : ""}
              </Text>
              <If when={props.machine.description}>
                <Text class="pt-1 text-xs leading-5 text-muted-foreground">
                  {props.machine.description}
                </Text>
              </If>
            </View>

            <View class="flex-row items-center gap-2">
              <Button
                testID="overview-ssh-home-btn"
                variant="primary"
                size="md"
                onPress={() => void openSshSession({ machineId: props.machine.id })}
              >
                <Icon name="terminal" size={14} tone="primary-foreground" />
                <Text class="text-sm font-medium text-primary-foreground">
                  SSH to Home (~)
                </Text>
              </Button>
              <Button
                testID="overview-console-home-btn"
                variant="secondary"
                size="md"
                onPress={() =>
                  void openExternalConsoleSession({ machineId: props.machine.id })
                }
              >
                <Icon name="external-link" size={14} tone="foreground" />
                <Text class="text-sm font-medium text-foreground">
                  Console
                </Text>
              </Button>
              <If when={!machinesLocked()}>
                <Button
                  variant="secondary"
                  size="md"
                  label="Edit"
                  onPress={() => props.onEditMachine(props.machine)}
                />
                <Button
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Delete machine"
                  onPress={() => void confirmDeleteMachine()}
                >
                  <Icon name="trash" size={14} tone="muted-foreground" />
                </Button>
              </If>
            </View>
          </View>

          <View class="rounded-(--radius-control) border border-border bg-muted px-3 py-2">
            <Text class="font-mono text-xs text-muted-foreground">
              {buildPreviewForMachine(props.machine, null)}
            </Text>
          </View>
        </View>

        {/* Saved Folders Section */}
        <View class="gap-3">
          <View class="flex-row items-center justify-between">
            <View class="gap-0.5">
              <Text class="text-sm font-semibold text-foreground">
                Saved Folders
              </Text>
              <Text class="text-xs text-muted-foreground">
                Launch SSH directly into a saved directory on {props.machine.name}.
              </Text>
            </View>
            <Button
              testID="overview-add-folder-btn"
              variant="secondary"
              size="sm"
              onPress={() => props.onAddFolder(props.machine)}
            >
              <Icon name="folder-plus" size={13} tone="foreground" />
              <Text class="text-xs font-medium text-foreground">Save Folder</Text>
            </Button>
          </View>

          <If
            when={folders().length > 0}
            else={
              <View class="items-center gap-2 rounded-(--radius-card) border border-dashed border-border bg-card p-6">
                <Text class="text-xs font-medium text-foreground">
                  No saved folders on {props.machine.name}
                </Text>
                <Text class="text-xs text-muted-foreground">
                  Save common repo or log directories to SSH into them in one click.
                </Text>
                <Button
                  variant="secondary"
                  size="sm"
                  label="Add first folder"
                  onPress={() => props.onAddFolder(props.machine)}
                />
              </View>
            }
          >
            <View class="gap-2">
              <Each of={folders()} key={(f) => f.id}>
                {(folder) => (
                  <View class="flex-row items-center justify-between gap-3 rounded-(--radius-card) border border-border bg-card px-4 py-3 hover:bg-hover">
                    <View class="flex-1 gap-0.5">
                      <View class="flex-row items-center gap-2">
                        <Icon
                          name="folder"
                          size={14}
                          tone={folder().pinned ? "ai-accent" : "foreground"}
                        />
                        <Text class="text-sm font-medium text-foreground">
                          {folder().label}
                        </Text>
                        <If when={folder().pinned}>
                          <Badge label="Pinned" tone="ai" />
                        </If>
                      </View>
                      <Text class="font-mono text-xs text-muted-foreground">
                        {folder().path}
                      </Text>
                    </View>

                    <View class="flex-row items-center gap-1.5">
                      <Button
                        testID={`overview-folder-ssh-${folder().id}`}
                        variant="primary"
                        size="sm"
                        onPress={() =>
                          void openSshSession({
                            machineId: props.machine.id,
                            folderPath: folder().path,
                            folderLabel: folder().label,
                          })
                        }
                      >
                        <Icon name="play" size={12} tone="primary-foreground" />
                        <Text class="text-xs font-medium text-primary-foreground">
                          SSH
                        </Text>
                      </Button>
                      <Button
                        testID={`overview-folder-console-${folder().id}`}
                        variant="secondary"
                        size="sm"
                        accessibilityLabel={`Open ${folder().label} in Console`}
                        onPress={() =>
                          void openExternalConsoleSession({
                            machineId: props.machine.id,
                            folderPath: folder().path,
                            folderLabel: folder().label,
                          })
                        }
                      >
                        <Icon name="external-link" size={12} tone="foreground" />
                        <Text class="text-xs font-medium text-foreground">
                          Console
                        </Text>
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        label="New Project"
                        onPress={() =>
                          props.onCreateProject(
                            props.machine.id,
                            folder().path,
                            folder().label,
                          )
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Pin ${folder().label}`}
                        onPress={() => togglePinFolder(props.machine.id, folder().id)}
                      >
                        <Icon
                          name="pin"
                          size={13}
                          tone={folder().pinned ? "ai-accent" : "muted-foreground"}
                        />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Edit ${folder().label}`}
                        onPress={() => props.onEditFolder(props.machine, folder())}
                      >
                        <Icon name="edit" size={13} tone="muted-foreground" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Delete ${folder().label}`}
                        onPress={() => deleteSavedFolder(props.machine.id, folder().id)}
                      >
                        <Icon name="trash" size={13} tone="muted-foreground" />
                      </Button>
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </View>
      </View>
    </Scroll>
  );
}

import { Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Checkbox, Input } from "nsh/base";
import type { GitFileChange, GitSnapshot } from "../../git/types";
import {
  commitAction,
  discardAllAction,
  discardFileAction,
  openFileDiff,
  resolveConflictAction,
  stageAllAction,
  stageFilesAction,
  unstageAllAction,
  unstageFilesAction,
} from "../../store/git";
import { Badge, type BadgeTone } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icons";

function statusTone(code: string): BadgeTone {
  switch (code) {
    case "A":
    case "?":
      return "connected";
    case "D":
      return "error";
    case "U":
      return "connecting";
    case "R":
    case "C":
      return "ai";
    default:
      return "neutral";
  }
}

function splitFileLists(files: readonly GitFileChange[]): {
  conflicts: GitFileChange[];
  staged: GitFileChange[];
  working: GitFileChange[];
} {
  const conflicts: GitFileChange[] = [];
  const staged: GitFileChange[] = [];
  const working: GitFileChange[] = [];

  for (const file of files) {
    if (file.conflicted) {
      conflicts.push(file);
      continue;
    }
    if (file.staged) staged.push(file);
    if (file.unstaged || file.untracked) working.push(file);
  }
  return { conflicts, staged, working };
}

export function GitChangesTab(props: {
  projectId: string;
  snapshot: GitSnapshot;
  busy: boolean;
}) {
  const commitMessage = signal("");
  const amend = signal(false);
  const stagedOpen = signal(true);
  const changesOpen = signal(true);

  const lists = () => splitFileLists(props.snapshot.files);
  const canCommit = () => {
    if (props.busy || !commitMessage().trim()) return false;
    if (lists().conflicts.length > 0) return false;
    return amend() || lists().staged.length > 0 || lists().working.length > 0;
  };

  const commitButtonLabel = () => {
    if (amend()) return "Amend Commit";
    if (lists().staged.length > 0) return `Commit Staged (${lists().staged.length})`;
    if (lists().working.length > 0) return "Stage All & Commit";
    return "Commit";
  };

  const submitCommit = async () => {
    if (!canCommit()) return;
    const stageAllFirst = lists().staged.length === 0 && lists().working.length > 0;
    const ok = await commitAction(props.projectId, commitMessage(), {
      amend: amend(),
      stageAllFirst,
    });
    if (ok) {
      commitMessage.set("");
      amend.set(false);
    }
  };

  const confirmDiscardFile = async (file: GitFileChange) => {
    const { action } = await AlertDialog.show({
      title: `Discard changes to "${file.path}"?`,
      description: file.untracked
        ? "This deletes the untracked file from the remote folder."
        : "This reverts uncommitted working tree edits for this file.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "discard", label: "Discard", role: "destructive" },
      ],
    });
    if (action === "discard") {
      await discardFileAction(props.projectId, file);
    }
  };

  const confirmDiscardAll = async () => {
    const { action } = await AlertDialog.show({
      title: "Discard all working tree changes?",
      description:
        "This resets all modified tracked files and removes all untracked files in the repository.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "discard", label: "Discard All", role: "destructive" },
      ],
    });
    if (action === "discard") {
      await discardAllAction(props.projectId);
    }
  };

  return (
    <Scroll class="flex-1" contentClass="p-2.5 gap-3">
      {/* Commit Box */}
      <View class="gap-2 rounded-(--radius) border border-border bg-card p-2.5">
        <Input
          testID="git-commit-message-input"
          value={commitMessage()}
          onChange={({ value }) => commitMessage.set(value)}
          placeholder="Commit message..."
          multiline
          accessibilityLabel="Commit message"
          class="h-20 rounded-(--radius-control) border border-input bg-surface-inset px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring"
        />
        <View class="flex-row items-center justify-between gap-2">
          <Checkbox
            testID="git-amend-checkbox"
            checked={amend()}
            onChange={({ checked }) => amend.set(checked)}
            class="flex-row items-center gap-1.5"
            indicatorClass="size-3.5 items-center justify-center rounded-sm border border-input bg-card checked:border-primary checked:bg-primary"
            indicator={
              <Text class="text-[10px] font-bold text-primary-foreground">
                {amend() ? "✓" : ""}
              </Text>
            }
          >
            <Text class="text-[11px] text-muted-foreground">Amend</Text>
          </Checkbox>

          <Button
            testID="git-commit-btn"
            variant="primary"
            size="sm"
            label={commitButtonLabel()}
            disabled={!canCommit()}
            onPress={() => void submitCommit()}
          />
        </View>
      </View>

      {/* Merge Conflicts */}
      <If when={lists().conflicts.length > 0}>
        <View class="gap-1.5 rounded-(--radius) border border-border bg-status-connecting-tint p-2">
          <Text class="text-[11px] font-semibold tracking-wider text-status-connecting">
            CONFLICTS ({lists().conflicts.length})
          </Text>
          <View class="gap-1">
            <Each of={lists().conflicts} key={(f) => `c:${f.path}`}>
              {(file) => (
                <View class="gap-1 rounded-(--radius-control) border border-border bg-card p-2">
                  <Button
                    variant="ghost"
                    onPress={() => void openFileDiff(props.projectId, file(), false)}
                    class="h-auto justify-start px-0 py-0 hover:bg-transparent active:bg-transparent"
                  >
                    <Text class="truncate font-mono text-xs text-foreground">
                      {file().path}
                    </Text>
                  </Button>
                  <View class="flex-row items-center gap-1">
                    <Button
                      variant="secondary"
                      size="xs"
                      label="Ours"
                      disabled={props.busy}
                      onPress={() =>
                        void resolveConflictAction(props.projectId, file().path, "ours")
                      }
                    />
                    <Button
                      variant="secondary"
                      size="xs"
                      label="Theirs"
                      disabled={props.busy}
                      onPress={() =>
                        void resolveConflictAction(props.projectId, file().path, "theirs")
                      }
                    />
                    <Button
                      variant="secondary"
                      size="xs"
                      label="Mark Resolved"
                      disabled={props.busy}
                      onPress={() =>
                        void stageFilesAction(props.projectId, [file().path])
                      }
                    />
                  </View>
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>

      {/* Staged Changes */}
      <View class="gap-1">
        <View class="flex-row items-center justify-between px-1">
          <Button
            variant="ghost"
            onPress={() => stagedOpen.update((v) => !v)}
            class="h-6 flex-1 justify-start gap-1.5 px-1"
          >
            <Icon
              name={stagedOpen() ? "chevron-down" : "chevron-right"}
              size={11}
              tone="muted-foreground"
            />
            <Text class="text-[11px] font-semibold tracking-wider text-muted-foreground">
              STAGED ({lists().staged.length})
            </Text>
          </Button>
          <If when={lists().staged.length > 0}>
            <Button
              testID="git-unstage-all-btn"
              variant="ghost"
              size="xs"
              label="Unstage All"
              disabled={props.busy}
              onPress={() => void unstageAllAction(props.projectId)}
            />
          </If>
        </View>

        <If when={stagedOpen()}>
          <If
            when={lists().staged.length > 0}
            else={
              <Text class="px-2 py-1 text-[11px] text-muted-foreground">
                No staged changes.
              </Text>
            }
          >
            <View class="gap-0.5">
              <Each of={lists().staged} key={(f) => `s:${f.path}`}>
                {(file) => (
                  <View class="flex-row items-center gap-1 rounded-(--radius-control) px-1.5 py-1 hover:bg-hover">
                    <Button
                      testID={`git-staged-file-${file().path}`}
                      variant="ghost"
                      onPress={() => void openFileDiff(props.projectId, file(), true)}
                      class="h-auto flex-1 justify-start px-1 py-0.5 hover:bg-transparent active:bg-transparent"
                    >
                      <View class="flex-1 flex-row items-center gap-1.5">
                        <Badge
                          label={file().indexStatus}
                          tone={statusTone(file().indexStatus)}
                        />
                        <Text class="flex-1 truncate font-mono text-xs text-foreground">
                          {file().path}
                        </Text>
                      </View>
                    </Button>
                    <Button
                      testID={`git-unstage-${file().path}`}
                      variant="ghost"
                      size="icon"
                      accessibilityLabel={`Unstage ${file().path}`}
                      disabled={props.busy}
                      onPress={() => void unstageFilesAction(props.projectId, [file().path])}
                      class="size-6"
                    >
                      <Icon name="minus" size={12} tone="muted-foreground" />
                    </Button>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </If>
      </View>

      {/* Unstaged & Untracked Changes */}
      <View class="gap-1">
        <View class="flex-row items-center justify-between px-1">
          <Button
            variant="ghost"
            onPress={() => changesOpen.update((v) => !v)}
            class="h-6 flex-1 justify-start gap-1.5 px-1"
          >
            <Icon
              name={changesOpen() ? "chevron-down" : "chevron-right"}
              size={11}
              tone="muted-foreground"
            />
            <Text class="text-[11px] font-semibold tracking-wider text-muted-foreground">
              CHANGES ({lists().working.length})
            </Text>
          </Button>
          <If when={lists().working.length > 0}>
            <View class="flex-row items-center gap-0.5">
              <Button
                testID="git-stage-all-btn"
                variant="ghost"
                size="xs"
                label="Stage All"
                disabled={props.busy}
                onPress={() => void stageAllAction(props.projectId)}
              />
              <Button
                testID="git-discard-all-btn"
                variant="ghost"
                size="xs"
                label="Discard"
                disabled={props.busy}
                onPress={() => void confirmDiscardAll()}
              />
            </View>
          </If>
        </View>

        <If when={changesOpen()}>
          <If
            when={lists().working.length > 0}
            else={
              <Text class="px-2 py-1 text-[11px] text-muted-foreground">
                Working tree clean.
              </Text>
            }
          >
            <View class="gap-0.5">
              <Each of={lists().working} key={(f) => `u:${f.path}`}>
                {(file) => {
                  const code = () => (file().untracked ? "?" : file().worktreeStatus);
                  return (
                    <View class="flex-row items-center gap-1 rounded-(--radius-control) px-1.5 py-1 hover:bg-hover">
                      <Button
                        testID={`git-changed-file-${file().path}`}
                        variant="ghost"
                        onPress={() => void openFileDiff(props.projectId, file(), false)}
                        class="h-auto flex-1 justify-start px-1 py-0.5 hover:bg-transparent active:bg-transparent"
                      >
                        <View class="flex-1 flex-row items-center gap-1.5">
                          <Badge label={code()} tone={statusTone(code())} />
                          <Text class="flex-1 truncate font-mono text-xs text-foreground">
                            {file().path}
                          </Text>
                        </View>
                      </Button>
                      <Button
                        testID={`git-stage-${file().path}`}
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Stage ${file().path}`}
                        disabled={props.busy}
                        onPress={() => void stageFilesAction(props.projectId, [file().path])}
                        class="size-6"
                      >
                        <Icon name="plus" size={12} tone="foreground" />
                      </Button>
                      <Button
                        testID={`git-discard-${file().path}`}
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Discard ${file().path}`}
                        disabled={props.busy}
                        onPress={() => void confirmDiscardFile(file())}
                        class="size-6"
                      >
                        <Icon name="undo" size={12} tone="muted-foreground" />
                      </Button>
                    </View>
                  );
                }}
              </Each>
            </View>
          </If>
        </If>
      </View>
    </Scroll>
  );
}

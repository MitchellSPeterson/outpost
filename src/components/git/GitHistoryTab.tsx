import { Clipboard, Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Checkbox, Input } from "nsh/base";
import type { GitCommit, GitSnapshot, GitStash } from "../../git/types";
import {
  applyStashAction,
  checkoutCommitAction,
  cherryPickAction,
  createStashAction,
  dropStashAction,
  openCommitDiff,
  openStashDiff,
  resetToCommitAction,
  revertCommitAction,
} from "../../store/git";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icons";

export function GitHistoryTab(props: {
  projectId: string;
  snapshot: GitSnapshot;
  busy: boolean;
}) {
  const stashMsg = signal("");
  const stashUntracked = signal(true);
  const stashesOpen = signal(false);
  const expandedSha = signal<string | null>(null);
  const copiedSha = signal<string | null>(null);

  const handleCreateStash = async () => {
    if (props.busy) return;
    const ok = await createStashAction(
      props.projectId,
      stashMsg(),
      stashUntracked(),
    );
    if (ok) {
      stashMsg.set("");
      stashesOpen.set(true);
    }
  };

  const confirmDropStash = async (stash: GitStash) => {
    const { action } = await AlertDialog.show({
      title: `Drop ${stash.ref}?`,
      description: stash.message,
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "drop", label: "Drop Stash", role: "destructive" },
      ],
    });
    if (action === "drop") {
      await dropStashAction(props.projectId, stash.ref);
    }
  };

  const confirmResetHard = async (commit: GitCommit) => {
    const { action } = await AlertDialog.show({
      title: `Hard reset to ${commit.shortSha}?`,
      description:
        "git reset --hard discards all uncommitted changes and moves the current branch here.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "reset", label: "Reset --hard", role: "destructive" },
      ],
    });
    if (action === "reset") {
      await resetToCommitAction(props.projectId, commit.sha, "hard");
    }
  };

  const copySha = async (sha: string) => {
    try {
      await Clipboard.writeText(sha);
      copiedSha.set(sha);
      setTimeout(() => {
        if (copiedSha() === sha) copiedSha.set(null);
      }, 1500);
    } catch {
      // Clipboard unavailable in headless tests.
    }
  };

  const toggleCommit = (commit: GitCommit) => {
    const next = expandedSha() === commit.sha ? null : commit.sha;
    expandedSha.set(next);
    if (next) {
      void openCommitDiff(props.projectId, commit.sha, commit.subject);
    }
  };

  return (
    <Scroll class="flex-1" contentClass="p-2.5 gap-3">
      {/* Stash Section */}
      <View class="gap-1.5 rounded-(--radius) border border-border bg-card p-2">
        <View class="flex-row items-center justify-between gap-1">
          <Button
            variant="ghost"
            onPress={() => stashesOpen.update((v) => !v)}
            class="h-6 flex-1 justify-start gap-1.5 px-1"
          >
            <Icon
              name={stashesOpen() ? "chevron-down" : "chevron-right"}
              size={11}
              tone="muted-foreground"
            />
            <Icon name="archive" size={11} tone="muted-foreground" />
            <Text class="text-[11px] font-semibold tracking-wider text-muted-foreground">
              STASHES ({props.snapshot.stashes.length})
            </Text>
          </Button>
        </View>

        <View class="flex-row items-center gap-1.5">
          <Input
            testID="git-stash-message-input"
            value={stashMsg()}
            onChange={({ value }) => stashMsg.set(value)}
            placeholder="Stash message (optional)"
            returnKeyType="done"
            onSubmit={() => void handleCreateStash()}
            accessibilityLabel="Stash message"
            class="h-7 flex-1 rounded-(--radius-control) border border-input bg-surface-inset px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring"
          />
          <Button
            testID="git-create-stash-btn"
            variant="secondary"
            size="xs"
            label="Stash"
            disabled={props.busy || props.snapshot.files.length === 0}
            onPress={() => void handleCreateStash()}
          />
        </View>

        <Checkbox
          checked={stashUntracked()}
          onChange={({ checked }) => stashUntracked.set(checked)}
          class="flex-row items-center gap-1.5 px-0.5"
          indicatorClass="size-3.5 items-center justify-center rounded-sm border border-input bg-card checked:border-primary checked:bg-primary"
          indicator={
            <Text class="text-[10px] font-bold text-primary-foreground">
              {stashUntracked() ? "✓" : ""}
            </Text>
          }
        >
          <Text class="text-[11px] text-muted-foreground">Include untracked files (-u)</Text>
        </Checkbox>

        <If when={stashesOpen()}>
          <If
            when={props.snapshot.stashes.length > 0}
            else={
              <Text class="px-1 py-1 text-[11px] text-muted-foreground">
                No stashes saved.
              </Text>
            }
          >
            <View class="gap-1 pt-1">
              <Each of={props.snapshot.stashes} key={(s) => s.ref}>
                {(stash) => (
                  <View class="gap-1 rounded-(--radius-control) border border-border bg-surface-inset p-2">
                    <View class="flex-row items-center justify-between gap-2">
                      <Text class="font-mono text-[11px] font-semibold text-foreground">
                        {stash().ref}
                      </Text>
                      <Text class="text-[10px] text-muted-foreground">
                        {stash().relativeDate}
                      </Text>
                    </View>
                    <Text class="truncate text-xs text-foreground">
                      {stash().message}
                    </Text>
                    <View class="flex-row items-center gap-1 pt-0.5">
                      <Button
                        testID={`git-stash-diff-${stash().ref}`}
                        variant="secondary"
                        size="xs"
                        label="Diff"
                        onPress={() => void openStashDiff(props.projectId, stash())}
                      />
                      <Button
                        variant="secondary"
                        size="xs"
                        label="Apply"
                        disabled={props.busy}
                        onPress={() =>
                          void applyStashAction(props.projectId, stash().ref, false)
                        }
                      />
                      <Button
                        testID={`git-stash-pop-${stash().ref}`}
                        variant="secondary"
                        size="xs"
                        label="Pop"
                        disabled={props.busy}
                        onPress={() =>
                          void applyStashAction(props.projectId, stash().ref, true)
                        }
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Drop ${stash().ref}`}
                        disabled={props.busy}
                        onPress={() => void confirmDropStash(stash())}
                        class="size-6"
                      >
                        <Icon name="trash" size={11} tone="muted-foreground" />
                      </Button>
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </If>
      </View>

      {/* Commits Log */}
      <View class="gap-1">
        <Text class="px-1 text-[11px] font-semibold tracking-wider text-muted-foreground">
          COMMITS ({props.snapshot.commits.length})
        </Text>
        <If
          when={props.snapshot.commits.length > 0}
          else={
            <Text class="px-2 py-1 text-[11px] text-muted-foreground">
              No commits yet.
            </Text>
          }
        >
          <View class="gap-1">
            <Each of={props.snapshot.commits} key={(c) => c.sha}>
              {(commit) => {
                const isExpanded = () => expandedSha() === commit().sha;
                return (
                  <View
                    class="rounded-(--radius-control) border"
                    classList={{
                      "border-border bg-card": isExpanded(),
                      "border-transparent hover:bg-hover": !isExpanded(),
                    }}
                  >
                    <Button
                      testID={`git-commit-row-${commit().shortSha}`}
                      variant="ghost"
                      onPress={() => toggleCommit(commit())}
                      class="h-auto w-full justify-start px-2 py-1.5 hover:bg-transparent active:bg-transparent"
                    >
                      <View class="flex-1 gap-0.5">
                        <View class="flex-row items-center gap-1.5">
                          <Icon name="git-commit" size={12} tone="muted-foreground" />
                          <Text class="font-mono text-[11px] font-semibold text-ai-accent">
                            {commit().shortSha}
                          </Text>
                          <Text class="flex-1 truncate text-xs font-medium text-foreground">
                            {commit().subject}
                          </Text>
                        </View>
                        <View class="flex-row flex-wrap items-center gap-1.5 pl-4">
                          <Text class="text-[10px] text-muted-foreground">
                            {commit().author} · {commit().relativeDate}
                          </Text>
                          <Each of={commit().refs.slice(0, 2)} key={(r) => r}>
                            {(refLabel) => <Badge label={refLabel()} tone="ai" />}
                          </Each>
                        </View>
                      </View>
                    </Button>

                    <If when={isExpanded()}>
                      <View class="flex-row flex-wrap items-center gap-1 border-t border-border px-2 py-1.5">
                        <Button
                          variant="secondary"
                          size="xs"
                          label="Diff"
                          onPress={() =>
                            void openCommitDiff(
                              props.projectId,
                              commit().sha,
                              commit().subject,
                            )
                          }
                        />
                        <Button
                          variant="secondary"
                          size="xs"
                          label={copiedSha() === commit().sha ? "Copied" : "Copy SHA"}
                          onPress={() => void copySha(commit().sha)}
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          label="Cherry-pick"
                          disabled={props.busy}
                          onPress={() => void cherryPickAction(props.projectId, commit().sha)}
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          label="Revert"
                          disabled={props.busy}
                          onPress={() => void revertCommitAction(props.projectId, commit().sha)}
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          label="Reset Soft"
                          disabled={props.busy}
                          onPress={() =>
                            void resetToCommitAction(props.projectId, commit().sha, "soft")
                          }
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          label="Reset Mixed"
                          disabled={props.busy}
                          onPress={() =>
                            void resetToCommitAction(props.projectId, commit().sha, "mixed")
                          }
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          label="Reset Hard"
                          disabled={props.busy}
                          onPress={() => void confirmResetHard(commit())}
                        />
                        <Button
                          variant="ghost"
                          size="xs"
                          label="Checkout"
                          disabled={props.busy}
                          onPress={() => void checkoutCommitAction(props.projectId, commit().sha)}
                        />
                      </View>
                    </If>
                  </View>
                );
              }}
            </Each>
          </View>
        </If>
      </View>
    </Scroll>
  );
}

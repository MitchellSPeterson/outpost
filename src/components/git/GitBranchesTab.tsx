import { Scroll, signal, Text, View } from "nsh";
import { AlertDialog, Input } from "nsh/base";
import type { GitBranch, GitSnapshot } from "../../git/types";
import {
  checkoutBranchAction,
  createBranchAction,
  deleteBranchAction,
  mergeBranchAction,
  rebaseBranchAction,
} from "../../store/git";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icons";

export function GitBranchesTab(props: {
  projectId: string;
  snapshot: GitSnapshot;
  busy: boolean;
}) {
  const newBranch = signal("");
  const remoteOpen = signal(false);

  const localBranches = () => props.snapshot.branches.filter((b) => !b.remote);
  const remoteBranches = () => props.snapshot.branches.filter((b) => b.remote);

  const handleCreateBranch = async () => {
    const clean = newBranch().trim();
    if (!clean || props.busy) return;
    const ok = await createBranchAction(props.projectId, clean);
    if (ok) {
      newBranch.set("");
    }
  };

  const confirmDeleteBranch = async (branch: GitBranch) => {
    const { action } = await AlertDialog.show({
      title: `Delete branch "${branch.name}"?`,
      description: "Deletes the local branch on the remote machine.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "delete", label: "Delete", role: "destructive" },
      ],
    });
    if (action !== "delete") return;

    const deleted = await deleteBranchAction(props.projectId, branch.name, false);
    if (!deleted) {
      const { action: forceAction } = await AlertDialog.show({
        title: `Force delete "${branch.name}"?`,
        description:
          "Safe delete failed (the branch may have unmerged commits). Force delete with git branch -D?",
        actions: [
          { id: "cancel", label: "Cancel", role: "cancel" },
          { id: "force", label: "Force Delete", role: "destructive" },
        ],
      });
      if (forceAction === "force") {
        await deleteBranchAction(props.projectId, branch.name, true);
      }
    }
  };

  const confirmRebase = async (branch: GitBranch) => {
    const { action } = await AlertDialog.show({
      title: `Rebase "${props.snapshot.branch}" onto "${branch.name}"?`,
      description: "Reapplies current branch commits on top of the selected branch.",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "rebase", label: "Rebase", role: "default" },
      ],
    });
    if (action === "rebase") {
      await rebaseBranchAction(props.projectId, branch.name);
    }
  };

  return (
    <Scroll class="flex-1" contentClass="p-2.5 gap-3">
      {/* New branch box */}
      <View class="flex-row items-center gap-1.5 rounded-(--radius) border border-border bg-card p-2">
        <Input
          testID="git-new-branch-input"
          value={newBranch()}
          onChange={({ value }) => newBranch.set(value)}
          placeholder="feat/new-branch"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="done"
          onSubmit={() => void handleCreateBranch()}
          accessibilityLabel="New branch name"
          class="h-8 flex-1 rounded-(--radius-control) border border-input bg-surface-inset px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring"
        />
        <Button
          testID="git-create-branch-btn"
          variant="primary"
          size="sm"
          label="Create"
          disabled={props.busy || !newBranch().trim()}
          onPress={() => void handleCreateBranch()}
        />
      </View>

      {/* Local Branches */}
      <View class="gap-1">
        <Text class="px-1 text-[11px] font-semibold tracking-wider text-muted-foreground">
          LOCAL ({localBranches().length})
        </Text>
        <If
          when={localBranches().length > 0}
          else={
            <Text class="px-2 py-1 text-[11px] text-muted-foreground">
              No local branches found.
            </Text>
          }
        >
          <View class="gap-1">
            <Each of={localBranches()} key={(b) => b.fullRef}>
              {(branch) => (
                <View
                  class="gap-1 rounded-(--radius-control) border px-2.5 py-2"
                  classList={{
                    "border-border bg-card": branch().current,
                    "border-transparent hover:bg-hover": !branch().current,
                  }}
                >
                  <View class="flex-row items-center justify-between gap-2">
                    <View class="flex-1 flex-row items-center gap-1.5">
                      <Icon
                        name={branch().current ? "check" : "git-branch"}
                        size={12}
                        tone={branch().current ? "status-connected" : "muted-foreground"}
                      />
                      <Text class="flex-1 truncate font-mono text-xs font-medium text-foreground">
                        {branch().name}
                      </Text>
                    </View>
                    <If when={branch().track}>
                      <Badge label={branch().track!} tone="ai" />
                    </If>
                  </View>

                  <View class="flex-row items-center justify-between gap-2">
                    <Text class="flex-1 truncate text-[11px] text-muted-foreground">
                      {branch().sha} {branch().subject}
                    </Text>
                  </View>

                  <If when={!branch().current}>
                    <View class="flex-row flex-wrap items-center gap-1 pt-0.5">
                      <Button
                        testID={`git-checkout-branch-${branch().name}`}
                        variant="secondary"
                        size="xs"
                        label="Checkout"
                        disabled={props.busy}
                        onPress={() => void checkoutBranchAction(props.projectId, branch())}
                      />
                      <Button
                        testID={`git-merge-branch-${branch().name}`}
                        variant="ghost"
                        size="xs"
                        label="Merge"
                        disabled={props.busy}
                        onPress={() => void mergeBranchAction(props.projectId, branch().name)}
                      />
                      <Button
                        testID={`git-rebase-branch-${branch().name}`}
                        variant="ghost"
                        size="xs"
                        label="Rebase"
                        disabled={props.busy}
                        onPress={() => void confirmRebase(branch())}
                      />
                      <Button
                        testID={`git-delete-branch-${branch().name}`}
                        variant="ghost"
                        size="icon"
                        accessibilityLabel={`Delete ${branch().name}`}
                        disabled={props.busy}
                        onPress={() => void confirmDeleteBranch(branch())}
                        class="size-6"
                      >
                        <Icon name="trash" size={11} tone="muted-foreground" />
                      </Button>
                    </View>
                  </If>
                </View>
              )}
            </Each>
          </View>
        </If>
      </View>

      {/* Remote Branches */}
      <View class="gap-1">
        <Button
          variant="ghost"
          onPress={() => remoteOpen.update((v) => !v)}
          class="h-6 justify-start gap-1.5 px-1"
        >
          <Icon
            name={remoteOpen() ? "chevron-down" : "chevron-right"}
            size={11}
            tone="muted-foreground"
          />
          <Text class="text-[11px] font-semibold tracking-wider text-muted-foreground">
            REMOTE ({remoteBranches().length})
          </Text>
        </Button>

        <If when={remoteOpen()}>
          <If
            when={remoteBranches().length > 0}
            else={
              <Text class="px-2 py-1 text-[11px] text-muted-foreground">
                No remote tracking branches. Click Fetch above to sync.
              </Text>
            }
          >
            <View class="gap-1">
              <Each of={remoteBranches()} key={(b) => b.fullRef}>
                {(branch) => (
                  <View class="gap-1 rounded-(--radius-control) px-2.5 py-2 hover:bg-hover">
                    <View class="flex-row items-center gap-1.5">
                      <Icon name="git-branch" size={12} tone="muted-foreground" />
                      <Text class="flex-1 truncate font-mono text-xs text-foreground">
                        {branch().name}
                      </Text>
                    </View>
                    <View class="flex-row items-center gap-1 pt-0.5">
                      <Button
                        testID={`git-checkout-branch-${branch().name}`}
                        variant="secondary"
                        size="xs"
                        label="Checkout"
                        disabled={props.busy}
                        onPress={() => void checkoutBranchAction(props.projectId, branch())}
                      />
                      <Button
                        variant="ghost"
                        size="xs"
                        label="Merge"
                        disabled={props.busy}
                        onPress={() => void mergeBranchAction(props.projectId, branch().name)}
                      />
                      <Button
                        variant="ghost"
                        size="xs"
                        label="Rebase"
                        disabled={props.busy}
                        onPress={() => void confirmRebase(branch())}
                      />
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </If>
        </If>
      </View>
    </Scroll>
  );
}

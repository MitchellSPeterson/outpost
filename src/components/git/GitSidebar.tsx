import { effect, signal, Text, View } from "nsh";
import { AlertDialog } from "nsh/base";
import type { GitOperationState } from "../../git/types";
import {
  abortOperationAction,
  clearGitNotice,
  closeProjectDiff,
  continueOperationAction,
  fetchAction,
  gitStateForProject,
  initRepoAction,
  pullAction,
  pushAction,
  refreshProjectGit,
  stageFilesAction,
  unstageFilesAction,
} from "../../store/git";
import {
  gitSidebarOpen,
  machineById,
  openExternalConsoleSession,
  selectedProject,
  toggleGitSidebar,
} from "../../store/workspace";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Icon } from "../../ui/Icons";
import { SegmentedControl } from "../../ui/SegmentedControl";
import { DiffViewer } from "./DiffViewer";
import { GitBranchesTab } from "./GitBranchesTab";
import { GitChangesTab } from "./GitChangesTab";
import { GitHistoryTab } from "./GitHistoryTab";

type GitTab = "changes" | "branches" | "history";

const GIT_TABS = [
  { value: "changes", label: "Changes", testID: "git-tab-changes" },
  { value: "branches", label: "Branches", testID: "git-tab-branches" },
  { value: "history", label: "History", testID: "git-tab-history" },
] as const;

function operationLabel(op: GitOperationState): string {
  switch (op) {
    case "merge":
      return "Merge in progress";
    case "rebase":
      return "Rebase in progress";
    case "cherry-pick":
      return "Cherry-pick in progress";
    case "revert":
      return "Revert in progress";
    default:
      return "";
  }
}

export function GitSidebar() {
  const activeTab = signal<GitTab>("changes");
  const diffExpanded = signal(false);

  let lastAutoLoadedKey: string | null = null;
  effect(() => {
    const open = gitSidebarOpen();
    const project = selectedProject();
    if (!open || !project) return;
    const key = `${project.id}:${project.machineId}:${project.folderPath}`;
    if (key === lastAutoLoadedKey) return;
    lastAutoLoadedKey = key;
    void refreshProjectGit(project.id);
  });

  const project = () => selectedProject();
  const state = () => gitStateForProject(project()?.id);
  const snapshot = () => state().snapshot;
  const machine = () => machineById(project()?.machineId);
  const isBusy = () => Boolean(state().busyAction);

  effect(() => {
    if (!state().diff && diffExpanded()) {
      diffExpanded.set(false);
    }
  });

  const confirmAbortOperation = async (
    projectId: string,
    op: Exclude<GitOperationState, "none">,
  ) => {
    const { action } = await AlertDialog.show({
      title: `Abort ${op}?`,
      description: `Runs git ${op} --abort and restores the state before the operation started.`,
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "abort", label: "Abort", role: "destructive" },
      ],
    });
    if (action === "abort") {
      await abortOperationAction(projectId, op);
    }
  };

  const confirmForcePush = async (projectId: string, branch: string) => {
    const { action } = await AlertDialog.show({
      title: `Force push "${branch}" with lease?`,
      description:
        "Rewrites remote branch history using --force-with-lease (fails safely if someone else pushed).",
      actions: [
        { id: "cancel", label: "Cancel", role: "cancel" },
        { id: "push", label: "Force Push", role: "destructive" },
      ],
    });
    if (action === "push") {
      await pushAction(projectId, { forceWithLease: true });
    }
  };

  const syncAheadBehindLabel = () => {
    const snap = snapshot();
    if (!snap) return "";
    const parts: string[] = [];
    if (snap.ahead > 0) parts.push(`↑${snap.ahead}`);
    if (snap.behind > 0) parts.push(`↓${snap.behind}`);
    return parts.join(" ");
  };

  const pushButtonLabel = () => {
    const snap = snapshot();
    if (!snap) return "Push";
    if (!snap.upstream && snap.branch && !snap.detached) return "Publish";
    return snap.ahead > 0 ? `Push ↑${snap.ahead}` : "Push";
  };

  return (
    <View
      testID="git-sidebar-root"
      class="flex-1 border-l border-sidebar-border bg-sidebar"
    >
      <If when={project()}>
        {(proj) => (
          <View class="flex-1">
            {/* Git Panel Header */}
            <View class="flex-row items-center justify-between gap-2 border-b border-sidebar-border px-3 py-2">
              <View class="flex-1 flex-row items-center gap-1.5">
                <Icon name="git-branch" size={14} tone="foreground" />
                <Text class="text-xs font-semibold text-sidebar-foreground">Git</Text>
                <If when={snapshot()?.isRepo}>
                  <Badge
                    label={
                      snapshot()!.detached
                        ? `@${snapshot()!.branch}`
                        : snapshot()!.branch
                    }
                    tone={snapshot()!.detached ? "connecting" : "ai"}
                  />
                </If>
                <If when={syncAheadBehindLabel()}>
                  <Badge label={syncAheadBehindLabel()} tone="neutral" />
                </If>
              </View>

              <View class="flex-row items-center gap-0.5">
                <Button
                  testID="git-refresh-btn"
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Refresh Git status"
                  disabled={state().loading}
                  onPress={() => void refreshProjectGit(proj().id)}
                  class="size-6"
                >
                  <Icon name="refresh" size={13} tone="muted-foreground" />
                </Button>
                <Button
                  testID="git-close-btn"
                  variant="ghost"
                  size="icon"
                  accessibilityLabel="Close Git sidebar"
                  onPress={toggleGitSidebar}
                  class="size-6"
                >
                  <Icon name="x" size={13} tone="muted-foreground" />
                </Button>
              </View>
            </View>

            {/* Sync Toolbar when repository is detected */}
            <If when={snapshot()?.isRepo}>
              <View class="flex-row flex-wrap items-center justify-between gap-1.5 border-b border-sidebar-border bg-card px-2.5 py-1.5">
                <View class="flex-row items-center gap-1">
                  <Button
                    testID="git-fetch-btn"
                    variant="secondary"
                    size="xs"
                    disabled={isBusy()}
                    onPress={() => void fetchAction(proj().id)}
                  >
                    <Icon name="refresh" size={11} tone="foreground" />
                    <Text class="text-xs font-medium text-secondary-foreground">
                      Fetch
                    </Text>
                  </Button>
                  <Button
                    testID="git-pull-btn"
                    variant="secondary"
                    size="xs"
                    disabled={isBusy() || !snapshot()!.upstream}
                    onPress={() => void pullAction(proj().id)}
                  >
                    <Icon name="arrow-down" size={11} tone="foreground" />
                    <Text class="text-xs font-medium text-secondary-foreground">
                      {snapshot()!.behind > 0 ? `Pull ↓${snapshot()!.behind}` : "Pull"}
                    </Text>
                  </Button>
                  <Button
                    testID="git-push-btn"
                    variant="secondary"
                    size="xs"
                    disabled={isBusy() || snapshot()!.detached}
                    onPress={() => {
                      const snap = snapshot()!;
                      const setUpstream = !snap.upstream && snap.branch ? snap.branch : null;
                      void pushAction(proj().id, { setUpstreamBranch: setUpstream });
                    }}
                  >
                    <Icon name="upload" size={11} tone="foreground" />
                    <Text class="text-xs font-medium text-secondary-foreground">
                      {pushButtonLabel()}
                    </Text>
                  </Button>
                </View>

                <If
                  when={
                    snapshot()!.upstream &&
                    (snapshot()!.ahead > 0 || snapshot()!.behind > 0)
                  }
                >
                  <Button
                    testID="git-force-push-btn"
                    variant="ghost"
                    size="xs"
                    label="Force"
                    disabled={isBusy()}
                    onPress={() =>
                      void confirmForcePush(proj().id, snapshot()!.branch)
                    }
                  />
                </If>
              </View>
            </If>

            {/* In-progress operation banner */}
            <If when={snapshot()?.isRepo && snapshot()!.operation !== "none"}>
              <View class="flex-row items-center justify-between gap-2 border-b border-border bg-status-connecting-tint px-3 py-1.5">
                <View class="flex-1 flex-row items-center gap-1.5">
                  <Icon name="git-merge" size={12} tone="status-connecting" />
                  <Text class="flex-1 truncate text-xs font-medium text-status-connecting">
                    {operationLabel(snapshot()!.operation)}
                  </Text>
                </View>
                <View class="flex-row items-center gap-1">
                  <Button
                    testID="git-continue-op-btn"
                    variant="secondary"
                    size="xs"
                    label="Continue"
                    disabled={isBusy()}
                    onPress={() => {
                      const op = snapshot()!.operation;
                      if (op !== "none") void continueOperationAction(proj().id, op);
                    }}
                  />
                  <Button
                    testID="git-abort-op-btn"
                    variant="danger"
                    size="xs"
                    label="Abort"
                    disabled={isBusy()}
                    onPress={() => {
                      const op = snapshot()!.operation;
                      if (op !== "none") void confirmAbortOperation(proj().id, op);
                    }}
                  />
                </View>
              </View>
            </If>

            {/* Busy / Notice / Error Banners */}
            <If when={state().busyAction}>
              {(label) => (
                <View class="border-b border-border bg-muted px-3 py-1">
                  <Text class="text-[11px] text-muted-foreground">{label()}</Text>
                </View>
              )}
            </If>

            <If when={state().error || state().notice}>
              {(() => {
                const isErr = () =>
                  Boolean(state().error) || state().notice?.tone === "error";
                const text = () => state().error ?? state().notice?.text ?? "";
                return (
                  <View
                    class="flex-row items-start justify-between gap-2 border-b border-border px-3 py-2"
                    classList={{
                      "bg-status-error-tint": isErr(),
                      "bg-status-connected-tint": !isErr(),
                    }}
                  >
                    <Text
                      class="flex-1 text-[11px]"
                      classList={{
                        "text-status-error": isErr(),
                        "text-status-connected": !isErr(),
                      }}
                    >
                      {text()}
                    </Text>
                    <View class="flex-row items-center gap-1">
                      <If when={state().error}>
                        <Button
                          variant="secondary"
                          size="xs"
                          label="Console"
                          onPress={() =>
                            void openExternalConsoleSession({
                              machineId: proj().machineId,
                              folderPath: proj().folderPath,
                              folderLabel: proj().folderLabel,
                            })
                          }
                        />
                      </If>
                      <Button
                        variant="ghost"
                        size="icon"
                        accessibilityLabel="Dismiss Git notice"
                        onPress={() => clearGitNotice(proj().id)}
                        class="size-5"
                      >
                        <Icon name="x" size={11} tone="muted-foreground" />
                      </Button>
                    </View>
                  </View>
                );
              })()}
            </If>

            {/* Main Content */}
            <If
              when={snapshot()?.isRepo}
              else={
                <View class="flex-1 items-center justify-center gap-3 p-5">
                  <Icon name="git-branch" size={24} tone="muted-foreground" />
                  <If
                    when={state().loading && !snapshot()}
                    else={
                      <If
                        when={snapshot() && !snapshot()!.isRepo}
                        else={
                          <View class="items-center gap-2">
                            <Text class="text-center text-xs font-medium text-foreground">
                              {state().error
                                ? "Could not load Git status"
                                : "Git status not loaded yet"}
                            </Text>
                            <Text class="text-center text-[11px] text-muted-foreground">
                              Uses SSH BatchMode into {machine()?.name ?? proj().machineId}:{" "}
                              {proj().folderPath}
                            </Text>
                            <View class="flex-row items-center gap-2 pt-1">
                              <Button
                                variant="primary"
                                size="sm"
                                label="Retry"
                                onPress={() => void refreshProjectGit(proj().id)}
                              />
                              <Button
                                variant="secondary"
                                size="sm"
                                label="Open in Console"
                                onPress={() =>
                                  void openExternalConsoleSession({
                                    machineId: proj().machineId,
                                    folderPath: proj().folderPath,
                                    folderLabel: proj().folderLabel,
                                  })
                                }
                              />
                            </View>
                          </View>
                        }
                      >
                        <View class="items-center gap-2">
                          <Text class="text-center text-xs font-semibold text-foreground">
                            Not a Git repository
                          </Text>
                          <Text class="text-center text-[11px] text-muted-foreground">
                            {proj().folderPath} on {machine()?.name ?? proj().machineId} is
                            not initialized with Git yet.
                          </Text>
                          <Button
                            testID="git-init-repo-btn"
                            variant="primary"
                            size="sm"
                            label="Initialize Git Repo"
                            disabled={isBusy()}
                            onPress={() => void initRepoAction(proj().id)}
                          />
                        </View>
                      </If>
                    }
                  >
                    <Text class="text-xs text-muted-foreground">
                      Checking Git status on {machine()?.name ?? proj().machineId}...
                    </Text>
                  </If>
                </View>
              }
            >
              <View class="flex-1">
                <View class="border-b border-sidebar-border px-2.5 py-2">
                  <SegmentedControl
                    options={GIT_TABS}
                    value={activeTab()}
                    onChange={activeTab.set}
                    accessibilityLabel="Git panel sections"
                  />
                </View>

                <View class="flex-1">
                  <If when={activeTab() === "changes"}>
                    <GitChangesTab
                      projectId={proj().id}
                      snapshot={snapshot()!}
                      busy={isBusy()}
                    />
                  </If>
                  <If when={activeTab() === "branches"}>
                    <GitBranchesTab
                      projectId={proj().id}
                      snapshot={snapshot()!}
                      busy={isBusy()}
                    />
                  </If>
                  <If when={activeTab() === "history"}>
                    <GitHistoryTab
                      projectId={proj().id}
                      snapshot={snapshot()!}
                      busy={isBusy()}
                    />
                  </If>
                </View>

                <If when={state().diff && !diffExpanded()}>
                  <View class="h-64">
                    <DiffViewer
                      diff={state().diff!}
                      busy={isBusy()}
                      expanded={false}
                      onClose={() => closeProjectDiff(proj().id)}
                      onToggleExpand={() => diffExpanded.set(true)}
                      onStageFile={(p) => void stageFilesAction(proj().id, [p])}
                      onUnstageFile={(p) => void unstageFilesAction(proj().id, [p])}
                    />
                  </View>
                </If>
              </View>
            </If>

            {/* Full-width Diff Modal */}
            <Dialog
              open={Boolean(state().diff && diffExpanded())}
              onOpenChange={(open) => diffExpanded.set(open)}
              title={state().diff?.title ?? "Diff"}
              description={state().diff?.subtitle}
              widthClass="w-[780px]"
            >
              <If when={state().diff}>
                {(d) => (
                  <View class="h-[500px] overflow-hidden rounded-(--radius-control) border border-border">
                    <DiffViewer
                      diff={d()}
                      busy={isBusy()}
                      expanded
                      onClose={() => {
                        diffExpanded.set(false);
                        closeProjectDiff(proj().id);
                      }}
                      onToggleExpand={() => diffExpanded.set(false)}
                      onStageFile={(p) => void stageFilesAction(proj().id, [p])}
                      onUnstageFile={(p) => void unstageFilesAction(proj().id, [p])}
                    />
                  </View>
                )}
              </If>
            </Dialog>
          </View>
        )}
      </If>
    </View>
  );
}

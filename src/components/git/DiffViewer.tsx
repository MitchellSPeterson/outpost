import { Scroll, Text, View } from "nsh";
import type { DiffLine, GitDiffView } from "../../git/types";
import { Badge, type BadgeTone } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icons";

function kindBadge(kind: GitDiffView["kind"]): { label: string; tone: BadgeTone } {
  switch (kind) {
    case "staged":
      return { label: "Staged", tone: "connected" };
    case "untracked":
      return { label: "Untracked", tone: "connecting" };
    case "commit":
      return { label: "Commit", tone: "ai" };
    case "stash":
      return { label: "Stash", tone: "neutral" };
    default:
      return { label: "Unstaged", tone: "neutral" };
  }
}

function lineRowClass(kind: DiffLine["kind"]): string {
  switch (kind) {
    case "add":
      return "bg-status-connected-tint";
    case "del":
      return "bg-status-error-tint";
    case "hunk":
      return "bg-ai-accent-tint";
    default:
      return "";
  }
}

function lineTextClass(kind: DiffLine["kind"]): string {
  switch (kind) {
    case "add":
      return "text-status-connected";
    case "del":
      return "text-status-error";
    case "hunk":
      return "text-ai-accent font-medium";
    case "meta":
      return "text-muted-foreground";
    default:
      return "text-foreground";
  }
}

function formatLineNumber(num?: number): string {
  if (num === undefined) return "   ";
  const str = String(num);
  return str.length >= 4 ? str : " ".repeat(4 - str.length) + str;
}

export function DiffViewer(props: {
  diff: GitDiffView;
  busy?: boolean;
  expanded?: boolean;
  onClose: () => void;
  onToggleExpand?: () => void;
  onStageFile?: (path: string) => void;
  onUnstageFile?: (path: string) => void;
}) {
  const badge = () => kindBadge(props.diff.kind);
  const indexedLines = () =>
    props.diff.lines.map((line, index) => ({ ...line, index }));

  return (
    <View
      testID="git-diff-viewer"
      class="flex-1 border-t border-sidebar-border bg-terminal-bg"
    >
      {/* Diff Header */}
      <View class="flex-row items-center justify-between gap-2 border-b border-border bg-terminal-chrome px-2.5 py-1.5">
        <View class="flex-1 flex-row items-center gap-1.5">
          <Icon name="file-diff" size={13} tone="muted-foreground" />
          <View class="flex-1 gap-0">
            <Text class="truncate font-mono text-[11px] font-semibold text-foreground">
              {props.diff.title}
            </Text>
            <If when={props.diff.subtitle}>
              <Text class="truncate text-[10px] text-muted-foreground">
                {props.diff.subtitle}
              </Text>
            </If>
          </View>
          <Badge label={badge().label} tone={badge().tone} />
        </View>

        <View class="flex-row items-center gap-1">
          <If when={props.diff.path && props.diff.kind === "staged" && props.onUnstageFile}>
            <Button
              variant="secondary"
              size="xs"
              label="Unstage"
              disabled={props.busy}
              onPress={() => props.onUnstageFile?.(props.diff.path!)}
            />
          </If>
          <If
            when={
              props.diff.path &&
              (props.diff.kind === "unstaged" || props.diff.kind === "untracked") &&
              props.onStageFile
            }
          >
            <Button
              variant="secondary"
              size="xs"
              label="Stage"
              disabled={props.busy}
              onPress={() => props.onStageFile?.(props.diff.path!)}
            />
          </If>
          <If when={props.onToggleExpand}>
            <Button
              testID="git-diff-expand-btn"
              variant="ghost"
              size="icon"
              accessibilityLabel={props.expanded ? "Collapse diff" : "Expand diff"}
              onPress={props.onToggleExpand}
              class="size-6"
            >
              <Icon name="maximize" size={12} tone="muted-foreground" />
            </Button>
          </If>
          <Button
            testID="git-diff-close-btn"
            variant="ghost"
            size="icon"
            accessibilityLabel="Close diff"
            onPress={props.onClose}
            class="size-6"
          >
            <Icon name="x" size={12} tone="muted-foreground" />
          </Button>
        </View>
      </View>

      {/* Diff Body */}
      <If
        when={!props.diff.loading}
        else={
          <View class="flex-1 items-center justify-center p-4">
            <Text class="text-xs text-muted-foreground">Loading diff...</Text>
          </View>
        }
      >
        <If
          when={!props.diff.error}
          else={
            <View class="flex-1 items-center justify-center p-4">
              <Text class="text-xs text-status-error">{props.diff.error}</Text>
            </View>
          }
        >
          <If
            when={indexedLines().length > 0}
            else={
              <View class="flex-1 items-center justify-center p-4">
                <Text class="text-xs text-muted-foreground">
                  No textual diff available (empty or binary change).
                </Text>
              </View>
            }
          >
            <Scroll class="flex-1" contentClass="py-1.5">
              <Each of={indexedLines()} key={(item) => String(item.index)}>
                {(item) => (
                  <View
                    class={`flex-row items-start px-2 py-0.5 ${lineRowClass(item().kind)}`}
                  >
                    <Text class="w-8 font-mono text-[10px] text-muted-foreground">
                      {formatLineNumber(item().oldLine)}
                    </Text>
                    <Text class="w-8 font-mono text-[10px] text-muted-foreground">
                      {formatLineNumber(item().newLine)}
                    </Text>
                    <Text class={`flex-1 font-mono text-[11px] ${lineTextClass(item().kind)}`}>
                      {item().text || " "}
                    </Text>
                  </View>
                )}
              </Each>
            </Scroll>
          </If>
        </If>
      </If>
    </View>
  );
}

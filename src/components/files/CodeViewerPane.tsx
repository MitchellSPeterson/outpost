import { Clipboard, signal, Text, View } from "nsh";
import { Editor, Input } from "nsh/base";
import { formatByteSize } from "../../files/parser";
import type { OpenRemoteFile } from "../../files/types";
import { closeOpenFile, reloadOpenFile } from "../../store/files";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Icon } from "../../ui/Icons";

function languageBadgeLabel(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0 || dot === fileName.length - 1) return "TEXT";
  return fileName.slice(dot + 1).toUpperCase();
}

export function CodeViewerPane(props: { file: OpenRemoteFile }) {
  const softWrap = signal(false);
  const searchOpen = signal(false);
  const searchQuery = signal("");
  const copied = signal(false);

  const copyContent = async () => {
    try {
      await Clipboard.writeText(props.file.content);
      copied.set(true);
      setTimeout(() => copied.set(false), 1500);
    } catch {
      // Clipboard unavailable in headless tests.
    }
  };

  return (
    <View
      testID="code-viewer-pane"
      class="absolute inset-0 z-10 bg-terminal-bg"
    >
      {/* Code Viewer Toolbar */}
      <View class="flex-row items-center justify-between gap-2 border-b border-border bg-terminal-chrome px-3 py-1.5">
        <View class="flex-1 flex-row items-center gap-2">
          <Icon name="file-code" size={13} tone="foreground" />
          <Text class="flex-1 truncate font-mono text-xs font-medium text-foreground">
            {props.file.path}
          </Text>
          <Badge label={languageBadgeLabel(props.file.name)} tone="ai" />
          <If when={!props.file.loading && !props.file.error}>
            <Badge label={formatByteSize(props.file.sizeBytes)} tone="neutral" />
          </If>
          <If when={props.file.truncated}>
            <Badge label="Truncated (256 KB)" tone="connecting" />
          </If>
        </View>

        <View class="flex-row items-center gap-1">
          <Button
            testID="code-viewer-find-btn"
            variant={searchOpen() ? "secondary" : "ghost"}
            size="xs"
            accessibilityLabel="Find in file"
            onPress={() => searchOpen.update((v) => !v)}
          >
            <Icon name="search" size={12} tone="muted-foreground" />
            <Text class="text-xs text-muted-foreground">Find</Text>
          </Button>
          <Button
            testID="code-viewer-wrap-btn"
            variant={softWrap() ? "secondary" : "ghost"}
            size="xs"
            accessibilityLabel="Toggle word wrap"
            onPress={() => softWrap.update((v) => !v)}
          >
            <Icon name="wrap-text" size={12} tone="muted-foreground" />
            <Text class="text-xs text-muted-foreground">Wrap</Text>
          </Button>
          <Button
            testID="code-viewer-copy-btn"
            variant="ghost"
            size="xs"
            accessibilityLabel="Copy file contents"
            disabled={props.file.loading || props.file.binary || Boolean(props.file.error)}
            onPress={() => void copyContent()}
          >
            <Icon
              name={copied() ? "check" : "copy"}
              size={12}
              tone={copied() ? "status-connected" : "muted-foreground"}
            />
            <Text class="text-xs text-muted-foreground">
              {copied() ? "Copied" : "Copy"}
            </Text>
          </Button>
          <Button
            testID="code-viewer-reload-btn"
            variant="ghost"
            size="xs"
            accessibilityLabel="Reload file"
            disabled={props.file.loading}
            onPress={() => void reloadOpenFile(props.file.id)}
          >
            <Icon name="refresh" size={12} tone="muted-foreground" />
            <Text class="text-xs text-muted-foreground">Reload</Text>
          </Button>
          <Button
            testID="code-viewer-close-btn"
            variant="ghost"
            size="xs"
            accessibilityLabel={`Close ${props.file.name}`}
            onPress={() => closeOpenFile(props.file.id)}
          >
            <Icon name="x" size={12} tone="muted-foreground" />
          </Button>
        </View>
      </View>

      {/* Find Bar */}
      <If when={searchOpen()}>
        <View class="flex-row items-center gap-2 border-b border-border bg-card px-3 py-1.5">
          <Input
            testID="code-viewer-search-input"
            value={searchQuery()}
            onChange={({ value }) => searchQuery.set(value)}
            placeholder="Find in file..."
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel="Find in file"
            class="h-7 w-72 rounded-(--radius-control) border border-input bg-surface-inset px-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-ring"
          />
          <Button
            variant="ghost"
            size="xs"
            label="Close"
            onPress={() => {
              searchQuery.set("");
              searchOpen.set(false);
            }}
          />
        </View>
      </If>

      {/* Body */}
      <If
        when={!props.file.loading}
        else={
          <View class="flex-1 items-center justify-center p-6">
            <Text class="text-xs text-muted-foreground">
              Reading {props.file.path} over SSH...
            </Text>
          </View>
        }
      >
        <If
          when={!props.file.error}
          else={
            <View class="flex-1 items-center justify-center gap-3 p-6">
              <Text class="text-center text-xs font-medium text-status-error">
                {props.file.error}
              </Text>
              <Button
                variant="secondary"
                size="sm"
                label="Retry"
                onPress={() => void reloadOpenFile(props.file.id)}
              />
            </View>
          }
        >
          <If
            when={!props.file.binary}
            else={
              <View class="flex-1 items-center justify-center gap-2 p-6">
                <Icon name="file-text" size={24} tone="muted-foreground" />
                <Text class="text-xs font-medium text-foreground">
                  Binary file preview disabled
                </Text>
                <Text class="text-xs text-muted-foreground">
                  {props.file.path} ({formatByteSize(props.file.sizeBytes)}) appears to contain binary data.
                </Text>
              </View>
            }
          >
            <Editor
              testID={`code-editor-${props.file.id}`}
              value={props.file.content}
              language={props.file.name}
              readOnly
              lineNumbers
              folding
              indentGuides
              softWrap={softWrap()}
              fontSize={13}
              lineHeight={20}
              search={
                searchOpen() && searchQuery().trim()
                  ? { query: searchQuery() }
                  : null
              }
              accessibilityLabel={`Code viewer for ${props.file.path}`}
              class="flex-1 bg-terminal-bg"
            />
          </If>
        </If>
      </If>
    </View>
  );
}

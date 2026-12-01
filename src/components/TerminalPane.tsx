import { Clipboard, signal, Text, View } from "nsh";
import { Terminal } from "nsh/base";
import { parseMachineTarget, type TerminalSession } from "../store/types";
import {
  attachTerminalRef,
  clearTerminalSession,
  closeSession,
  machineById,
  openExternalConsoleSession,
  reconnectSession,
  resizeTerminalSession,
  sendTerminalInput,
  setSessionRemoteTitle,
} from "../store/workspace";
import { Badge, type BadgeTone } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icons";

export function TerminalPane(props: {
  session: TerminalSession;
  visible: boolean;
}) {
  const copied = signal(false);

  const statusTone = (): BadgeTone => {
    switch (props.session.status) {
      case "connected":
        return "connected";
      case "connecting":
        return "connecting";
      case "error":
        return "error";
      default:
        return "neutral";
    }
  };

  const statusLabel = () => {
    switch (props.session.status) {
      case "connected":
        return "Connected";
      case "connecting":
        return "Connecting";
      case "error":
        return "Error";
      default:
        return "Exited";
    }
  };

  const machine = () => machineById(props.session.machineId);
  const targetLabel = () => {
    const m = machine();
    if (!m) return props.session.machineId;
    const parsed = parseMachineTarget(m);
    return parsed.source === "default"
      ? `${parsed.target} (default user)`
      : parsed.target;
  };

  const exitStatusText = () => {
    const base =
      props.session.errorMessage ??
      `SSH session exited${props.session.exitCode !== undefined && props.session.exitCode !== null ? ` (code ${props.session.exitCode})` : ""}.`;
    if (base.includes("Open in Console")) {
      return base;
    }
    return `${base} If this host requires a password or host-key prompt, use Open in Console.`;
  };

  const copyCommand = async () => {
    try {
      await Clipboard.writeText(props.session.commandPreview);
      copied.set(true);
      setTimeout(() => copied.set(false), 1500);
    } catch {
      // Clipboard unavailable in test/restricted context.
    }
  };

  return (
    <View
      class="absolute inset-0 bg-terminal-bg"
      classList={{
        "invisible pointer-events-none": !props.visible,
        "z-10": props.visible,
      }}
    >
      {/* Session toolbar */}
      <View class="flex-row items-center justify-between gap-2 border-b border-border bg-terminal-chrome px-3 py-1.5">
        <View class="flex-1 flex-row items-center gap-2">
          <Badge dot label={statusLabel()} tone={statusTone()} />
          <Text class="truncate text-xs font-medium text-foreground">
            {targetLabel()}
          </Text>
          <View class="rounded-(--radius-control) border border-border bg-card px-2 py-0.5">
            <Text class="truncate font-mono text-[11px] text-muted-foreground">
              {props.session.folderPath ?? "~"}
            </Text>
          </View>
        </View>

        <View class="flex-row items-center gap-1">
          <Button
            testID={`console-session-${props.session.id}`}
            variant="ghost"
            size="xs"
            accessibilityLabel="Open in Windows Console"
            onPress={() =>
              void openExternalConsoleSession({
                machineId: props.session.machineId,
                folderPath: props.session.folderPath,
                folderLabel: props.session.folderLabel,
              })
            }
          >
            <Icon name="external-link" size={12} tone="muted-foreground" />
            <Text class="text-xs text-muted-foreground">Console</Text>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            accessibilityLabel="Copy SSH command"
            onPress={() => void copyCommand()}
          >
            <Icon
              name={copied() ? "check" : "copy"}
              size={12}
              tone={copied() ? "status-connected" : "muted-foreground"}
            />
            <Text class="text-xs text-muted-foreground">
              {copied() ? "Copied" : "Copy cmd"}
            </Text>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            label="Clear"
            onPress={() => clearTerminalSession(props.session.id)}
          />
          <Button
            variant="ghost"
            size="xs"
            onPress={() => void reconnectSession(props.session.id)}
          >
            <Icon name="refresh" size={12} tone="muted-foreground" />
            <Text class="text-xs text-muted-foreground">Reconnect</Text>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            accessibilityLabel="Close terminal session"
            onPress={() => closeSession(props.session.id)}
          >
            <Icon name="x" size={12} tone="muted-foreground" />
          </Button>
        </View>
      </View>

      {/* Native Terminal Surface */}
      <Terminal
        testID={`terminal-${props.session.id}`}
        ref={(r) => attachTerminalRef(props.session.id, r)}
        scrollback={5000}
        fontSize={13}
        lineHeight={18}
        accessibilityLabel={`SSH terminal for ${props.session.title}`}
        cursorClass="bg-primary/70"
        onData={({ data }) => sendTerminalInput(props.session.id, data)}
        onResize={({ cols, rows }) => resizeTerminalSession(props.session.id, cols, rows)}
        onTitleChange={({ title }) => setSessionRemoteTitle(props.session.id, title)}
        class="flex-1 bg-terminal-bg px-3 py-2"
      />

      {/* Exit / error bar */}
      <If when={props.session.status === "exited" || props.session.status === "error"}>
        <View class="flex-row items-center justify-between gap-2 border-t border-border bg-card px-3 py-2">
          <Text class="flex-1 text-xs text-muted-foreground">
            {exitStatusText()}
          </Text>
          <View class="flex-row items-center gap-1.5">
            <Button
              testID={`debug-session-${props.session.id}`}
              variant="secondary"
              size="xs"
              label="Debug (-v)"
              onPress={() => void reconnectSession(props.session.id, { verbose: true })}
            />
            <Button
              variant="secondary"
              size="xs"
              label="Open in Console"
              onPress={() =>
                void openExternalConsoleSession({
                  machineId: props.session.machineId,
                  folderPath: props.session.folderPath,
                  folderLabel: props.session.folderLabel,
                })
              }
            />
            <Button
              variant="primary"
              size="xs"
              label="Reconnect"
              onPress={() => void reconnectSession(props.session.id)}
            />
          </View>
        </View>
      </If>
    </View>
  );
}

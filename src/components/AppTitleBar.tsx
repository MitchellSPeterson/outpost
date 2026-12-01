import { Text, View } from "nsh";
import { TitleBar } from "nsh/base";
import { activeAiProvider } from "../ai/registry";
import { parseMachineTarget } from "../store/types";
import { activeOpenFile } from "../store/files";
import {
  activeSession,
  gitSidebarOpen,
  machineById,
  selectedMachine,
  selectedProject,
  setCommandPaletteOpen,
  toggleGitSidebar,
  toggleSidebar,
} from "../store/workspace";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icons";

export function AppTitleBar(props: { onNewProject: () => void }) {
  const breadcrumb = () => {
    const file = activeOpenFile();
    if (file) {
      const m = machineById(file.machineId);
      const target = m ? parseMachineTarget(m).target : file.machineId;
      return `${file.path}  ·  ${target}`;
    }
    const sess = activeSession();
    if (sess) {
      const m = machineById(sess.machineId);
      const target = m ? parseMachineTarget(m).target : sess.machineId;
      const folder = sess.folderLabel ?? sess.folderPath ?? "~";
      return `${sess.title}  ·  ${target}  ·  ${folder}`;
    }
    const proj = selectedProject();
    if (proj) {
      const m = machineById(proj.machineId);
      const target = m ? parseMachineTarget(m).target : proj.machineId;
      return `${proj.name}  ·  ${target}  ·  ${proj.folderPath}`;
    }
    const mach = selectedMachine();
    if (mach) {
      return `${mach.name}  ·  ${parseMachineTarget(mach).target}`;
    }
    return "Windows SSH Workspace";
  };

  return (
    <TitleBar class="h-10 border-b border-border bg-surface-inset">
      <View class="flex-1 flex-row items-center gap-2 px-3">
        <View class="flex-row items-center gap-2">
          <View class="size-5 items-center justify-center rounded-(--radius-control) bg-primary">
            <Icon name="terminal" size={12} tone="primary-foreground" strokeWidth={2.2} />
          </View>
          <Text class="text-xs font-semibold tracking-tight text-foreground">
            Outpost
          </Text>
        </View>

        <Button
          testID="toggle-sidebar-btn"
          variant="ghost"
          size="icon"
          accessibilityLabel="Toggle sidebar"
          onPress={toggleSidebar}
        >
          <Icon name="panel-left" size={14} tone="muted-foreground" />
        </Button>

        <Text class="flex-1 truncate text-xs text-muted-foreground">
          {breadcrumb()}
        </Text>

        <Button
          testID="open-command-palette-btn"
          variant="secondary"
          size="sm"
          accessibilityLabel="Open command palette"
          onPress={() => setCommandPaletteOpen(true)}
          class="w-64 justify-between px-2.5"
        >
          <View class="flex-1 flex-row items-center gap-1.5">
            <Icon name="search" size={12} tone="muted-foreground" />
            <Text class="flex-1 text-xs text-muted-foreground">
              Jump to machine, folder...
            </Text>
            <Text class="text-[10px] font-medium text-muted-foreground">
              Ctrl+Shift+P
            </Text>
          </View>
        </Button>

        <Button
          testID="titlebar-new-project-btn"
          variant="secondary"
          size="sm"
          onPress={props.onNewProject}
        >
          <Icon name="plus" size={12} tone="foreground" />
          <Text class="text-xs font-medium text-foreground">New Project</Text>
        </Button>

        <Badge
          label={activeAiProvider().configured ? activeAiProvider().name : "AI hook ready"}
          tone="ai"
        />

        <If when={selectedProject()}>
          <Button
            testID="toggle-git-sidebar-btn"
            variant={gitSidebarOpen() ? "secondary" : "ghost"}
            size="icon"
            accessibilityLabel="Toggle Git sidebar"
            onPress={toggleGitSidebar}
          >
            <Icon name="panel-right" size={14} tone="foreground" />
          </Button>
        </If>
      </View>
    </TitleBar>
  );
}

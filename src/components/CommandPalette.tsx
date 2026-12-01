import { platform, Text, View } from "nsh";
import { Command, type CommandItem, Dialog as BaseDialog } from "nsh/base";
import { parseMachineTarget } from "../store/types";
import {
  appearance,
  commandPaletteOpen,
  machines,
  machinesLocked,
  openRightSidebarTab,
  openSshSession,
  projects,
  selectedProject,
  selectSession,
  sessions,
  setAppearance,
  setCommandPaletteOpen,
  toggleSidebar,
} from "../store/workspace";
import { refreshFileExplorer } from "../store/files";
import { refreshProjectGit } from "../store/git";

export function CommandPalette(props: {
  onNewProject: () => void;
  onAddMachine: () => void;
  onImportSsh: () => void;
}) {
  const items = (): CommandItem[] => {
    const out: CommandItem[] = [];

    for (const sess of sessions()) {
      out.push({
        id: `session:${sess.id}`,
        label: `Focus session: ${sess.remoteTitle || sess.title}`,
        group: "Active Sessions",
        keywords: [sess.folderPath ?? "~", "ssh", "terminal"],
      });
    }

    for (const proj of projects()) {
      const m = machines().find((item) => item.id === proj.machineId);
      out.push({
        id: `project:${proj.id}`,
        label: `Open SSH in project: ${proj.name}`,
        group: "Projects",
        keywords: [proj.folderPath, m?.name ?? "", m?.host ?? ""],
      });
    }

    for (const machine of machines()) {
      const parsed = parseMachineTarget(machine);
      out.push({
        id: `machine:${machine.id}`,
        label: `SSH to ${machine.name} (${parsed.target})`,
        group: "Pre-defined Machines",
        keywords: [machine.host, parsed.user ?? "default", "home"],
      });

      for (const folder of machine.savedFolders) {
        out.push({
          id: `folder:${machine.id}:${folder.id}`,
          label: `${machine.name} / ${folder.label} (${folder.path})`,
          group: "Saved Folders",
          keywords: [folder.path, folder.label, machine.name, parsed.target],
        });
      }
    }

    out.push({
      id: "action:new-project",
      label: "New Project",
      group: "Actions",
      shortcut: "ctrl+shift+n",
    });
    if (!machinesLocked()) {
      out.push({
        id: "action:add-machine",
        label: "Add Pre-defined Machine",
        group: "Actions",
      });
      out.push({
        id: "action:import-ssh",
        label: "Import Hosts from ~/.ssh/config",
        group: "Actions",
      });
    }
    out.push({
      id: "action:toggle-sidebar",
      label: "Toggle Sidebar",
      group: "Actions",
      shortcut: "ctrl+shift+b",
    });
    if (selectedProject()) {
      out.push({
        id: "action:toggle-git-sidebar",
        label: "Toggle Git Sidebar",
        group: "Actions",
        shortcut: "ctrl+shift+g",
      });
      out.push({
        id: "action:open-file-explorer",
        label: "Open File Explorer",
        group: "Actions",
        shortcut: "ctrl+shift+e",
      });
      out.push({
        id: "action:refresh-git",
        label: "Refresh Git Status",
        group: "Actions",
      });
      out.push({
        id: "action:refresh-files",
        label: "Refresh File Explorer",
        group: "Actions",
      });
    }
    out.push({
      id: "action:cycle-theme",
      label: `Cycle Appearance (current: ${appearance()})`,
      group: "Actions",
    });

    return out;
  };

  const handleSelect = (id: string) => {
    setCommandPaletteOpen(false);
    if (id.startsWith("session:")) {
      selectSession(id.slice("session:".length));
      return;
    }
    if (id.startsWith("project:")) {
      const pid = id.slice("project:".length);
      const proj = projects().find((p) => p.id === pid);
      if (proj) {
        void openSshSession({
          machineId: proj.machineId,
          folderPath: proj.folderPath,
          folderLabel: proj.folderLabel,
          projectId: proj.id,
        });
      }
      return;
    }
    if (id.startsWith("machine:")) {
      const mid = id.slice("machine:".length);
      void openSshSession({ machineId: mid });
      return;
    }
    if (id.startsWith("folder:")) {
      const parts = id.split(":");
      const mid = parts[1];
      const fid = parts[2];
      const machine = machines().find((m) => m.id === mid);
      const folder = machine?.savedFolders.find((f) => f.id === fid);
      if (machine && folder) {
        void openSshSession({
          machineId: machine.id,
          folderPath: folder.path,
          folderLabel: folder.label,
        });
      }
      return;
    }
    switch (id) {
      case "action:new-project":
        props.onNewProject();
        break;
      case "action:add-machine":
        props.onAddMachine();
        break;
      case "action:import-ssh":
        props.onImportSsh();
        break;
      case "action:toggle-sidebar":
        toggleSidebar();
        break;
      case "action:toggle-git-sidebar":
        openRightSidebarTab("git");
        break;
      case "action:open-file-explorer":
        openRightSidebarTab("files");
        break;
      case "action:refresh-git": {
        const proj = selectedProject();
        if (proj) void refreshProjectGit(proj.id);
        break;
      }
      case "action:refresh-files": {
        const proj = selectedProject();
        if (proj) void refreshFileExplorer(proj.id);
        break;
      }
      case "action:cycle-theme": {
        const order = ["system", "dark", "light"] as const;
        const idx = order.indexOf(appearance());
        setAppearance(order[(idx + 1) % order.length]);
        break;
      }
    }
  };

  return (
    <BaseDialog
      open={commandPaletteOpen()}
      onOpenChange={(e) => setCommandPaletteOpen(e.open)}
      accessibilityLabel="Command palette"
      animation="fade"
      backdropClass={platform.desktop ? "bg-transparent" : "bg-foreground/20"}
      class="m-auto w-[560px] max-w-full overflow-hidden rounded-(--radius) border border-border bg-popover shadow-lg"
    >
      <Command
        items={items()}
        placeholder="Jump to a project, machine, saved folder, or action..."
        accessibilityLabel="Command palette"
        searchAccessibilityLabel="Search workspace commands"
        autoFocus
        onSelect={({ id }) => handleSelect(id)}
        class="w-full"
        searchBarClass="flex-row items-center gap-2 border-b border-border px-3"
        searchClass="h-11 flex-1 text-sm text-foreground placeholder:text-muted-foreground"
        listClass="max-h-80 p-1.5"
        groupClass="px-2 py-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground"
        separatorClass="-mx-1 my-1 h-px bg-border"
        itemClass="group h-8 flex-row items-center rounded-(--radius-control) px-2.5 focus:bg-accent disabled:opacity-50"
        empty={
          <Text class="py-6 text-center text-xs text-muted-foreground">
            No matching projects, machines, or saved folders.
          </Text>
        }
        renderItem={(entry) => (
          <View class="flex-1 flex-row items-center justify-between gap-2">
            <Text class="flex-1 truncate text-xs text-foreground group-focus:text-accent-foreground">
              {entry.label}
            </Text>
            <If when={entry.shortcutLabel}>
              <Text class="text-[11px] text-muted-foreground">
                {entry.shortcutLabel}
              </Text>
            </If>
          </View>
        )}
      />
    </BaseDialog>
  );
}

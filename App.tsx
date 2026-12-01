import { cleanup, keymap, mount, signal, Text, View } from "nsh";
import { ResizablePanel, ResizablePanelGroup } from "nsh/base";
import { Window } from "nsh/desktop";
import { AppTitleBar } from "./src/components/AppTitleBar";
import { CommandPalette } from "./src/components/CommandPalette";
import { FolderDialog } from "./src/components/dialogs/FolderDialog";
import { ImportSshDialog } from "./src/components/dialogs/ImportSshDialog";
import { MachineDialog } from "./src/components/dialogs/MachineDialog";
import { ProjectDialog } from "./src/components/dialogs/ProjectDialog";
import { ProjectWorkspace } from "./src/components/ProjectWorkspace";
import { RightSidebar } from "./src/components/RightSidebar";
import { Sidebar } from "./src/components/Sidebar";
import type { Machine, Project, SavedFolder } from "./src/store/types";
import {
  activeSessionId,
  closeAllSessions,
  closeSession,
  commandPaletteOpen,
  gitSidebarOpen,
  gitSidebarWidth,
  initWorkspace,
  machinesLocked,
  openRightSidebarTab,
  openSshSession,
  selectedMachine,
  selectedProject,
  setCommandPaletteOpen,
  setGitSidebarWidth,
  setSidebarWidth,
  sidebarOpen,
  sidebarWidth,
  toggleSidebar,
  workspaceReady,
} from "./src/store/workspace";

function App() {
  const machineDialogOpen = signal(false);
  const editingMachine = signal<Machine | null>(null);

  const folderDialogOpen = signal(false);
  const folderTargetMachine = signal<Machine | null>(null);
  const editingFolder = signal<SavedFolder | null>(null);

  const projectDialogOpen = signal(false);
  const editingProject = signal<Project | null>(null);
  const projectDefaultMachineId = signal<string | null>(null);
  const projectDefaultFolderPath = signal<string | null>(null);
  const projectDefaultFolderLabel = signal<string | null>(null);

  const importDialogOpen = signal(false);

  const openNewMachineDialog = () => {
    if (machinesLocked()) return;
    editingMachine.set(null);
    machineDialogOpen.set(true);
  };

  const openEditMachineDialog = (machine: Machine) => {
    if (machinesLocked()) return;
    editingMachine.set(machine);
    machineDialogOpen.set(true);
  };

  const openAddFolderDialog = (machine: Machine) => {
    folderTargetMachine.set(machine);
    editingFolder.set(null);
    folderDialogOpen.set(true);
  };

  const openEditFolderDialog = (machine: Machine, folder: SavedFolder) => {
    folderTargetMachine.set(machine);
    editingFolder.set(folder);
    folderDialogOpen.set(true);
  };

  const openNewProjectDialog = (
    machineId?: string,
    folderPath?: string,
    folderLabel?: string,
  ) => {
    editingProject.set(null);
    projectDefaultMachineId.set(machineId ?? selectedMachine()?.id ?? null);
    projectDefaultFolderPath.set(folderPath ?? null);
    projectDefaultFolderLabel.set(folderLabel ?? null);
    projectDialogOpen.set(true);
  };

  const openEditProjectDialog = (project: Project) => {
    editingProject.set(project);
    projectDefaultMachineId.set(null);
    projectDefaultFolderPath.set(null);
    projectDefaultFolderLabel.set(null);
    projectDialogOpen.set(true);
  };

  const openImportDialog = () => {
    if (machinesLocked()) return;
    importDialogOpen.set(true);
  };

  void initWorkspace();
  cleanup(() => closeAllSessions());

  // Terminal-safe shortcuts so Ctrl+C/D/K/L/R/W/Z always reach remote SSH shells.
  keymap.bind({
    "ctrl+shift+p": () => setCommandPaletteOpen(!commandPaletteOpen()),
    "ctrl+shift+k": () => setCommandPaletteOpen(!commandPaletteOpen()),
    "ctrl+shift+b": () => toggleSidebar(),
    "ctrl+shift+g": () => openRightSidebarTab("git"),
    "ctrl+shift+e": () => openRightSidebarTab("files"),
    "ctrl+shift+n": () => openNewProjectDialog(),
    "ctrl+shift+t": () => {
      const proj = selectedProject();
      if (proj) {
        void openSshSession({
          machineId: proj.machineId,
          folderPath: proj.folderPath,
          folderLabel: proj.folderLabel,
          projectId: proj.id,
        });
        return;
      }
      const mach = selectedMachine();
      if (mach) {
        void openSshSession({ machineId: mach.id });
      }
    },
    "ctrl+shift+w": () => {
      const sid = activeSessionId();
      if (sid) closeSession(sid);
    },
  });

  const windowTitle = () => {
    const proj = selectedProject();
    if (proj) return `${proj.name} — Outpost`;
    const mach = selectedMachine();
    if (mach) return `${mach.name} — Outpost`;
    return "Outpost";
  };

  return (
    <Window
      id="main"
      title={windowTitle()}
      titleBar={{ style: "hidden", height: 40 }}
      defaultSize={{ width: 1280, height: 820 }}
      minSize={{ width: 900, height: 580 }}
    >
      <View class="flex-1 bg-background">
        <AppTitleBar onNewProject={() => openNewProjectDialog()} />

        <If
          when={workspaceReady()}
          else={
            <View class="flex-1 items-center justify-center bg-background">
              <Text class="text-xs text-muted-foreground">Loading Outpost...</Text>
            </View>
          }
        >
          <ResizablePanelGroup
            axis="horizontal"
            handleClass="bg-border hover:bg-ring active:bg-primary"
            handleAccessibilityLabel="Resize workspace sidebar"
            class="flex-1"
          >
            <ResizablePanel
              visible={sidebarOpen()}
              fixed
              size={sidebarWidth()}
              minSize={220}
              maxSize={420}
              onResize={({ size }) => setSidebarWidth(size)}
            >
              <Sidebar
                onNewProject={openNewProjectDialog}
                onEditProject={openEditProjectDialog}
                onAddMachine={openNewMachineDialog}
                onEditMachine={openEditMachineDialog}
                onImportSsh={openImportDialog}
                onAddFolder={openAddFolderDialog}
                onEditFolder={openEditFolderDialog}
              />
            </ResizablePanel>
            <ResizablePanel minSize={360}>
              <ProjectWorkspace
                onNewProject={openNewProjectDialog}
                onAddMachine={openNewMachineDialog}
                onEditMachine={openEditMachineDialog}
                onAddFolder={openAddFolderDialog}
                onEditFolder={openEditFolderDialog}
              />
            </ResizablePanel>
            <ResizablePanel
              visible={Boolean(selectedProject()) && gitSidebarOpen()}
              fixed
              size={gitSidebarWidth()}
              minSize={280}
              maxSize={560}
              onResize={({ size }) => setGitSidebarWidth(size)}
            >
              <RightSidebar />
            </ResizablePanel>
          </ResizablePanelGroup>
        </If>

        <MachineDialog
          open={machineDialogOpen()}
          onOpenChange={machineDialogOpen.set}
          machine={editingMachine()}
        />
        <FolderDialog
          open={folderDialogOpen()}
          onOpenChange={folderDialogOpen.set}
          machine={folderTargetMachine()}
          folder={editingFolder()}
        />
        <ProjectDialog
          open={projectDialogOpen()}
          onOpenChange={projectDialogOpen.set}
          project={editingProject()}
          defaultMachineId={projectDefaultMachineId()}
          defaultFolderPath={projectDefaultFolderPath()}
          defaultFolderLabel={projectDefaultFolderLabel()}
        />
        <ImportSshDialog
          open={importDialogOpen()}
          onOpenChange={importDialogOpen.set}
        />
        <CommandPalette
          onNewProject={() => openNewProjectDialog()}
          onAddMachine={openNewMachineDialog}
          onImportSsh={openImportDialog}
        />
      </View>
    </Window>
  );
}

mount(App);

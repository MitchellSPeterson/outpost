import { effect, View } from "nsh";
import { preloadProjectFiles } from "../store/files";
import { rightSidebarTab, selectedProject, setRightSidebarTab } from "../store/workspace";
import { SegmentedControl } from "../ui/SegmentedControl";
import { FileExplorerSidebar } from "./files/FileExplorerSidebar";
import { GitSidebar } from "./git/GitSidebar";

const RIGHT_SIDEBAR_TABS = [
  { value: "git", label: "Git", testID: "right-tab-git" },
  { value: "files", label: "Files", testID: "right-tab-files" },
] as const;

export function RightSidebar() {
  let lastPreloadedKey: string | null = null;
  effect(() => {
    const project = selectedProject();
    if (!project) return;
    const key = `${project.id}:${project.machineId}:${project.folderPath}`;
    if (key === lastPreloadedKey) return;
    lastPreloadedKey = key;
    void preloadProjectFiles(project.id);
  });

  return (
    <View testID="right-sidebar-root" class="flex-1 border-l border-sidebar-border bg-sidebar">
      <View class="border-b border-sidebar-border bg-surface-inset px-2.5 py-1.5">
        <SegmentedControl
          options={RIGHT_SIDEBAR_TABS}
          value={rightSidebarTab()}
          onChange={setRightSidebarTab}
          accessibilityLabel="Right sidebar mode"
        />
      </View>

      <View class="flex-1">
        <If when={rightSidebarTab() === "git"} else={<FileExplorerSidebar />}>
          <GitSidebar />
        </If>
      </View>
    </View>
  );
}

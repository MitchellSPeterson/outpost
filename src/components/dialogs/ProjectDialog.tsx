import { effect, signal, Text, View } from "nsh";
import { Checkbox, Select, type SelectItem } from "nsh/base";
import { parseMachineTarget, type Project } from "../../store/types";
import {
  addProject,
  addSavedFolder,
  machineById,
  machines,
  updateProject,
} from "../../store/workspace";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";

export function ProjectDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project?: Project | null;
  defaultMachineId?: string | null;
  defaultFolderPath?: string | null;
  defaultFolderLabel?: string | null;
}) {
  const name = signal("");
  const machineId = signal("");
  const folderPath = signal("");
  const folderLabel = signal("");
  const alsoSaveFolder = signal(false);
  const tried = signal(false);

  effect(() => {
    if (!props.open) return;
    const allMachines = machines();
    const editing = props.project;
    const initialMachineId =
      editing?.machineId ??
      props.defaultMachineId ??
      allMachines[0]?.id ??
      "";
    const initialMachine = machineById(initialMachineId);
    const firstSaved = initialMachine?.savedFolders[0];

    name.set(editing?.name ?? "");
    machineId.set(initialMachineId);
    folderPath.set(
      editing?.folderPath ??
        props.defaultFolderPath ??
        firstSaved?.path ??
        "~",
    );
    folderLabel.set(
      editing?.folderLabel ??
        props.defaultFolderLabel ??
        firstSaved?.label ??
        "",
    );
    alsoSaveFolder.set(false);
    tried.set(false);
  });

  const selectedMachine = () => machineById(machineId());

  const machineItems = (): SelectItem[] =>
    machines().map((m) => {
      const target = parseMachineTarget(m);
      return {
        value: m.id,
        title: `${m.name} (${target.target})`,
      };
    });

  const savedFolderItems = (): SelectItem[] => {
    const m = selectedMachine();
    if (!m) return [];
    return [
      { value: "~", title: "Home (~)" },
      ...m.savedFolders.map((f) => ({
        value: f.path,
        title: `${f.label} — ${f.path}`,
      })),
    ];
  };

  const machineTitle = () => {
    const m = selectedMachine();
    if (!m) return "Pick a pre-defined machine";
    return `${m.name} (${parseMachineTarget(m).target})`;
  };

  const folderPickerTitle = () => {
    const m = selectedMachine();
    const currentPath = folderPath().trim();
    if (currentPath === "~") return "Home (~)";
    const match = m?.savedFolders.find((f) => f.path === currentPath);
    return match ? `${match.label} — ${match.path}` : "Choose saved folder or type below";
  };

  const isExistingSavedFolder = () => {
    const m = selectedMachine();
    const p = folderPath().trim();
    if (!m || !p || p === "~") return true;
    return m.savedFolders.some((f) => f.path === p);
  };

  const nameError = () => {
    if (!tried()) return null;
    return name().trim() ? null : "Enter a project name.";
  };

  const machineError = () => {
    if (!tried()) return null;
    return selectedMachine() ? null : "Select a pre-defined machine.";
  };

  const folderError = () => {
    if (!tried()) return null;
    return folderPath().trim() ? null : "Enter a remote folder path.";
  };

  const save = () => {
    tried.set(true);
    if (nameError() || machineError() || folderError()) return;

    const m = selectedMachine();
    if (!m) return;

    const cleanPath = folderPath().trim();
    const cleanLabel =
      folderLabel().trim() ||
      m.savedFolders.find((f) => f.path === cleanPath)?.label ||
      undefined;

    if (alsoSaveFolder() && !isExistingSavedFolder()) {
      addSavedFolder(m.id, {
        label: cleanLabel ?? name().trim(),
        path: cleanPath,
        pinned: false,
      });
    }

    if (props.project) {
      updateProject(props.project.id, {
        name: name().trim(),
        machineId: m.id,
        folderPath: cleanPath,
        folderLabel: cleanLabel,
      });
    } else {
      addProject({
        name: name().trim(),
        machineId: m.id,
        folderPath: cleanPath,
        folderLabel: cleanLabel,
      });
    }
    props.onOpenChange(false);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.project ? "Edit project" : "New project"}
      description="Bind a project workspace to a pre-defined machine and remote folder."
      footer={
        <>
          <Button
            variant="secondary"
            label="Cancel"
            onPress={() => props.onOpenChange(false)}
          />
          <Button
            testID="project-save-btn"
            variant="primary"
            label={props.project ? "Save project" : "Create project"}
            onPress={save}
          />
        </>
      }
    >
      <Field
        testID="project-name-input"
        label="Project name"
        value={name()}
        onChange={name.set}
        placeholder="Payments API"
        error={nameError()}
      />
      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">Pre-defined machine</Text>
        <Select
          testID="project-machine-select"
          items={machineItems()}
          value={machineId() || null}
          onChange={({ value }) => {
            if (!value) return;
            machineId.set(value);
            const nextMachine = machineById(value);
            const first = nextMachine?.savedFolders[0];
            if (first) {
              folderPath.set(first.path);
              folderLabel.set(first.label);
            } else {
              folderPath.set("~");
              folderLabel.set("");
            }
          }}
          accessibilityLabel="Pre-defined machine"
          offset={4}
          popupClass="rounded-(--radius) border border-border bg-popover p-1 shadow-md"
          itemClass="rounded-(--radius-control) px-2.5 py-1.5 text-xs text-popover-foreground focus:bg-accent"
          trigger={
            <View class="h-9 flex-row items-center justify-between rounded-(--radius-control) border border-input bg-card px-2.5 hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
              <Text class="text-sm text-foreground">{machineTitle()}</Text>
              <Text class="text-xs text-muted-foreground">▾</Text>
            </View>
          }
        />
        <If when={machineError()}>
          <Text class="text-xs text-destructive">{machineError()}</Text>
        </If>
      </View>
      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">Saved folder preset</Text>
        <Select
          items={savedFolderItems()}
          value={folderPath().trim() || null}
          onChange={({ value }) => {
            if (!value) return;
            folderPath.set(value);
            const match = selectedMachine()?.savedFolders.find((f) => f.path === value);
            folderLabel.set(match?.label ?? "");
          }}
          accessibilityLabel="Saved folder preset"
          offset={4}
          popupClass="rounded-(--radius) border border-border bg-popover p-1 shadow-md"
          itemClass="rounded-(--radius-control) px-2.5 py-1.5 text-xs text-popover-foreground focus:bg-accent"
          trigger={
            <View class="h-9 flex-row items-center justify-between rounded-(--radius-control) border border-input bg-card px-2.5 hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
              <Text class="text-sm text-muted-foreground">{folderPickerTitle()}</Text>
              <Text class="text-xs text-muted-foreground">▾</Text>
            </View>
          }
        />
      </View>
      <Field
        testID="project-folder-input"
        label="Remote folder path"
        value={folderPath()}
        onChange={folderPath.set}
        placeholder="/srv/payments or ~/work/payments"
        error={folderError()}
        returnKeyType="done"
        onSubmit={save}
      />
      <If when={!isExistingSavedFolder()}>
        <Checkbox
          checked={alsoSaveFolder()}
          onChange={({ checked }) => alsoSaveFolder.set(checked)}
          class="flex-row items-center gap-2"
          indicatorClass="size-4 items-center justify-center rounded-sm border border-input bg-card checked:border-primary checked:bg-primary"
          indicator={
            <Text class="text-[11px] font-bold text-primary-foreground">
              {alsoSaveFolder() ? "✓" : ""}
            </Text>
          }
        >
          <Text class="text-xs text-foreground">
            Also save this folder onto {selectedMachine()?.name ?? "this machine"}
          </Text>
        </Checkbox>
      </If>
    </Dialog>
  );
}

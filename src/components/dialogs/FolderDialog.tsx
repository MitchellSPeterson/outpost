import { effect, signal, Text } from "nsh";
import { Checkbox } from "nsh/base";
import type { Machine, SavedFolder } from "../../store/types";
import { addSavedFolder, updateSavedFolder } from "../../store/workspace";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";

export function FolderDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  machine: Machine | null;
  folder?: SavedFolder | null;
}) {
  const label = signal("");
  const path = signal("");
  const pinned = signal(false);
  const tried = signal(false);

  effect(() => {
    if (!props.open) return;
    label.set(props.folder?.label ?? "");
    path.set(props.folder?.path ?? "");
    pinned.set(Boolean(props.folder?.pinned));
    tried.set(false);
  });

  const pathError = () => {
    if (!tried()) return null;
    return path().trim() ? null : "Enter a remote folder path.";
  };

  const save = () => {
    tried.set(true);
    if (!props.machine || pathError()) return;

    if (props.folder) {
      updateSavedFolder(props.machine.id, props.folder.id, {
        label: label().trim() || path().trim(),
        path: path().trim(),
        pinned: pinned(),
      });
    } else {
      addSavedFolder(props.machine.id, {
        label: label().trim() || path().trim(),
        path: path().trim(),
        pinned: pinned(),
      });
    }
    props.onOpenChange(false);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.folder ? "Edit saved folder" : "Save folder for SSH"}
      description={
        props.machine
          ? `Machine: ${props.machine.name}`
          : "Choose a remote folder path on this machine."
      }
      footer={
        <>
          <Button
            variant="secondary"
            label="Cancel"
            onPress={() => props.onOpenChange(false)}
          />
          <Button
            testID="folder-save-btn"
            variant="primary"
            label={props.folder ? "Save folder" : "Add folder"}
            onPress={save}
          />
        </>
      }
    >
      <Field
        testID="folder-label-input"
        label="Label"
        value={label()}
        onChange={label.set}
        placeholder="API Service"
      />
      <Field
        testID="folder-path-input"
        label="Remote folder path"
        value={path()}
        onChange={path.set}
        placeholder="/srv/api or ~/workspace"
        helper="Used to cd directly into this directory when opening SSH."
        error={pathError()}
        returnKeyType="done"
        onSubmit={save}
      />
      <Checkbox
        testID="folder-pin-checkbox"
        checked={pinned()}
        onChange={({ checked }) => pinned.set(checked)}
        class="flex-row items-center gap-2 pt-1"
        indicatorClass="size-4 items-center justify-center rounded-sm border border-input bg-card checked:border-primary checked:bg-primary"
        indicator={
          <Text class="text-[11px] font-bold text-primary-foreground">
            {pinned() ? "✓" : ""}
          </Text>
        }
      >
        <Text class="text-xs text-foreground">Pin near the top of this machine's folders</Text>
      </Checkbox>
    </Dialog>
  );
}

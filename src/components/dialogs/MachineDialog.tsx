import { effect, signal, Text, View } from "nsh";
import { Select, type SelectItem } from "nsh/base";
import {
  type Machine,
  type RemoteShell,
  validateMachineHostInput,
  validateOptionalUserInput,
} from "../../store/types";
import { addMachine, updateMachine } from "../../store/workspace";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";
import { Field } from "../../ui/Field";

const SHELL_ITEMS: SelectItem[] = [
  { value: "posix", title: "POSIX shell (Linux / macOS)" },
  { value: "powershell", title: "Windows PowerShell" },
  { value: "cmd", title: "Windows Command Prompt (cmd.exe)" },
];

export function MachineDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  machine?: Machine | null;
}) {
  const name = signal("");
  const host = signal("");
  const user = signal("");
  const port = signal("");
  const identityFile = signal("");
  const remoteShell = signal<RemoteShell>("posix");
  const description = signal("");
  const tried = signal(false);

  effect(() => {
    if (!props.open) return;
    const m = props.machine;
    name.set(m?.name ?? "");
    host.set(m?.host ?? "");
    user.set(m?.user ?? "");
    port.set(m?.port ? String(m.port) : "");
    identityFile.set(m?.identityFile ?? "");
    remoteShell.set(m?.remoteShell ?? "posix");
    description.set(m?.description ?? "");
    tried.set(false);
  });

  const nameError = () => {
    if (!tried()) return null;
    return name().trim() ? null : "Enter a machine name.";
  };

  const hostError = () => {
    if (!tried()) return null;
    return validateMachineHostInput(host());
  };

  const userError = () => {
    if (!tried()) return null;
    return validateOptionalUserInput(user());
  };

  const portError = () => {
    if (!tried()) return null;
    const raw = port().trim();
    if (!raw) return null;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
      return "Enter a valid TCP port (1 to 65535).";
    }
    return null;
  };

  const shellTitle = () =>
    SHELL_ITEMS.find((i) => i.value === remoteShell())?.title ??
    "POSIX shell (Linux / macOS)";

  const save = () => {
    tried.set(true);
    if (nameError() || hostError() || userError() || portError()) return;

    const cleanPort = port().trim() ? Number(port().trim()) : undefined;
    const payload = {
      name: name().trim(),
      host: host().trim(),
      user: user().trim() || undefined,
      port: cleanPort,
      identityFile: identityFile().trim() || undefined,
      remoteShell: remoteShell(),
      description: description().trim() || undefined,
    };

    if (props.machine) {
      updateMachine(props.machine.id, payload);
    } else {
      addMachine(payload);
    }
    props.onOpenChange(false);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title={props.machine ? "Edit pre-defined machine" : "Add pre-defined machine"}
      description="Only machines saved here can be connected via SSH."
      footer={
        <>
          <Button
            variant="secondary"
            label="Cancel"
            onPress={() => props.onOpenChange(false)}
          />
          <Button
            testID="machine-save-btn"
            variant="primary"
            label={props.machine ? "Save changes" : "Add machine"}
            onPress={save}
          />
        </>
      }
    >
      <Field
        testID="machine-name-input"
        label="Display name"
        value={name()}
        onChange={name.set}
        placeholder="dev-linux-01"
        error={nameError()}
      />
      <Field
        testID="machine-host-input"
        label="Host or username@host"
        value={host()}
        onChange={host.set}
        placeholder="dev-linux-01.internal or alice@10.20.4.18"
        helper="Supports a hostname, ~/.ssh/config alias, or username@host."
        error={hostError()}
      />
      <Field
        testID="machine-user-input"
        label="SSH user (optional)"
        value={user()}
        onChange={user.set}
        placeholder="Leave blank for ~/.ssh/config or Windows user"
        helper="Optional. Overrides any user in username@host; leave blank to omit user@."
        error={userError()}
      />
      <View class="flex-row gap-3">
        <View class="w-32">
          <Field
            testID="machine-port-input"
            label="Port (optional)"
            value={port()}
            onChange={port.set}
            placeholder="22"
            error={portError()}
          />
        </View>
        <View class="flex-1">
          <Field
            testID="machine-identity-input"
            label="Identity file (optional)"
            value={identityFile()}
            onChange={identityFile.set}
            placeholder="~/.ssh/id_ed25519"
          />
        </View>
      </View>
      <View class="gap-1.5">
        <Text class="text-xs font-medium text-foreground">Remote shell</Text>
        <Select
          items={SHELL_ITEMS}
          value={remoteShell()}
          onChange={({ value }) => {
            if (value === "posix" || value === "powershell" || value === "cmd") {
              remoteShell.set(value);
            }
          }}
          accessibilityLabel="Remote shell"
          offset={4}
          popupClass="rounded-(--radius) border border-border bg-popover p-1 shadow-md"
          itemClass="rounded-(--radius-control) px-2.5 py-1.5 text-xs text-popover-foreground focus:bg-accent"
          trigger={
            <View class="h-9 flex-row items-center justify-between rounded-(--radius-control) border border-input bg-card px-2.5 hover:bg-hover focus-visible:ring-2 focus-visible:ring-ring">
              <Text class="text-sm text-foreground">{shellTitle()}</Text>
              <Text class="text-xs text-muted-foreground">▾</Text>
            </View>
          }
        />
      </View>
      <Field
        testID="machine-description-input"
        label="Notes (optional)"
        value={description()}
        onChange={description.set}
        placeholder="Shared team build server"
        returnKeyType="done"
        onSubmit={save}
      />
    </Dialog>
  );
}

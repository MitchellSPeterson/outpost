import { cleanup, effect, Scroll, signal, Text, View } from "nsh";
import { Checkbox } from "nsh/base";
import { type DiscoveredHost, readLocalSshConfig } from "../../ssh/config";
import { importDiscoveredHosts } from "../../store/workspace";
import { Badge } from "../../ui/Badge";
import { Button } from "../../ui/Button";
import { Dialog } from "../../ui/Dialog";

export function ImportSshDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const discovered = signal<DiscoveredHost[]>([]);
  const selectedAliases = signal<string[]>([]);

  effect(() => {
    if (!props.open) return;
    let cancelled = false;
    cleanup(() => {
      cancelled = true;
    });
    void (async () => {
      try {
        const hosts = await readLocalSshConfig();
        if (cancelled) return;
        discovered.set(hosts);
        selectedAliases.set(hosts.map((h) => h.alias));
      } catch {
        if (cancelled) return;
        discovered.set([]);
        selectedAliases.set([]);
      }
    })();
  });

  const toggleAlias = (alias: string, checked: boolean) => {
    selectedAliases.update((list) =>
      checked
        ? list.includes(alias)
          ? list
          : [...list, alias]
        : list.filter((item) => item !== alias),
    );
  };

  const importSelected = () => {
    const picked = new Set(selectedAliases());
    const toImport = discovered().filter((h) => picked.has(h.alias));
    importDiscoveredHosts(toImport);
    props.onOpenChange(false);
  };

  return (
    <Dialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Import from ~/.ssh/config"
      description="Choose pre-defined host aliases from your local OpenSSH config. Hosts without a User entry remain optional."
      widthClass="w-[520px]"
      footer={
        <>
          <Button
            variant="secondary"
            label="Cancel"
            onPress={() => props.onOpenChange(false)}
          />
          <Button
            testID="import-confirm-btn"
            variant="primary"
            label={`Import ${selectedAliases().length}`}
            disabled={selectedAliases().length === 0}
            onPress={importSelected}
          />
        </>
      }
    >
      <If
        when={discovered().length > 0}
        else={
          <View class="rounded-(--radius) border border-border bg-muted p-4">
            <Text class="text-xs text-muted-foreground">
              No concrete Host blocks were found in ~/.ssh/config. Add hosts manually or deploy a machines.json file.
            </Text>
          </View>
        }
      >
        <Scroll class="max-h-72 rounded-(--radius) border border-border bg-card">
          <View class="p-1.5 gap-1">
            <Each of={discovered()} key={(h) => h.alias}>
              {(host) => {
                const isChecked = () => selectedAliases().includes(host().alias);
                const userLabel = () =>
                  host().user ? `user: ${host().user}` : "default user";
                return (
                  <View class="flex-row items-center justify-between rounded-(--radius-control) px-2.5 py-2 hover:bg-hover">
                    <Checkbox
                      checked={isChecked()}
                      onChange={({ checked }) => toggleAlias(host().alias, checked)}
                      class="flex-1 flex-row items-center gap-2.5"
                      indicatorClass="size-4 items-center justify-center rounded-sm border border-input bg-card checked:border-primary checked:bg-primary"
                      indicator={
                        <Text class="text-[11px] font-bold text-primary-foreground">
                          {isChecked() ? "✓" : ""}
                        </Text>
                      }
                    >
                      <View class="flex-1 gap-0.5">
                        <Text class="text-xs font-medium text-foreground">
                          {host().alias}
                        </Text>
                        <Text class="text-[11px] text-muted-foreground">
                          {host().hostName ?? host().alias}
                          {host().port ? `:${host().port}` : ""}
                        </Text>
                      </View>
                    </Checkbox>
                    <Badge
                      label={userLabel()}
                      tone={host().user ? "neutral" : "connected"}
                    />
                  </View>
                );
              }}
            </Each>
          </View>
        </Scroll>
      </If>
    </Dialog>
  );
}

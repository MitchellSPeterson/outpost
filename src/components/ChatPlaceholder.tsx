import { Scroll, signal, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import { activeAiProvider } from "../ai/registry";
import { parseMachineTarget } from "../store/types";
import {
  machineById,
  messagesForProject,
  selectedProject,
  sendChatMessage,
} from "../store/workspace";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icons";

const INTEGRATION_GUIDE_MD = `### Work AI Tool Hook

Outpost scopes each AI chat thread to the active **Project** (its pre-defined machine and remote folder).

To connect your internal work AI tool or CLI:

1. Implement \`AiChatProvider\` in \`src/ai/provider.ts\`.
2. Call \`registerAiProvider(myProvider)\` from \`src/ai/registry.ts\` at startup.
3. Stream \`{ type: "delta", text }\` chunks into this native \`TextView\`.`;

export function ChatPlaceholder(props: { onNewProject: () => void }) {
  const draft = signal("");
  const project = () => selectedProject();
  const machine = () => machineById(project()?.machineId);
  const messages = () => {
    const proj = project();
    return proj ? messagesForProject(proj.id) : [];
  };

  const submit = () => {
    const proj = project();
    const text = draft().trim();
    if (!proj || !text) return;
    draft.set("");
    void sendChatMessage(proj.id, text);
  };

  return (
    <If
      when={project()}
      else={
        <EmptyState
          icon="sparkles"
          title="Select or create a Project for AI Chat"
          description="AI threads attach to a Project so your work AI tool knows which machine and folder you are working in."
          actionLabel="Create Project"
          onAction={props.onNewProject}
        />
      }
    >
      {(proj) => (
        <View class="flex-1 bg-background">
          <Scroll class="flex-1" contentClass="p-6 gap-4">
            <View class="w-full max-w-[780px] self-center gap-4">
              {/* Project context banner */}
              <View class="flex-row items-center justify-between rounded-(--radius-card) border border-border bg-card px-4 py-3">
                <View class="flex-row items-center gap-2.5">
                  <View class="size-7 items-center justify-center rounded-(--radius-control) bg-ai-accent-tint">
                    <Icon name="sparkles" size={14} tone="ai-accent" />
                  </View>
                  <View class="gap-0.5">
                    <Text class="text-xs font-semibold text-foreground">
                      {proj().name}
                    </Text>
                    <Text class="font-mono text-[11px] text-muted-foreground">
                      {machine()
                        ? `${parseMachineTarget(machine()!).target} · ${proj().folderPath}`
                        : proj().folderPath}
                    </Text>
                  </View>
                </View>
                <Badge
                  label={
                    activeAiProvider().configured
                      ? activeAiProvider().name
                      : "Provider not wired"
                  }
                  tone="ai"
                />
              </View>

              {/* Setup guide when unconfigured and no messages yet */}
              <If when={!activeAiProvider().configured && messages().length === 0}>
                <View class="rounded-(--radius-card) border border-border bg-card p-5">
                  <TextView
                    markdown={INTEGRATION_GUIDE_MD}
                    selectable
                    classes={{
                      heading3: "text-sm font-semibold text-foreground",
                      paragraph: "text-xs leading-5 text-muted-foreground",
                      code: "rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground",
                    }}
                  />
                </View>
              </If>

              {/* Chat transcript */}
              <Each of={messages()} key={(m) => m.id}>
                {(msg) => (
                  <View
                    class="rounded-(--radius-card) border border-border p-4"
                    classList={{
                      "bg-surface-raised self-end max-w-[85%]": msg().role === "user",
                      "bg-card": msg().role !== "user",
                    }}
                  >
                    <Text class="pb-1 text-[11px] font-semibold text-muted-foreground">
                      {msg().role === "user" ? "You" : activeAiProvider().name}
                    </Text>
                    <TextView
                      markdown={msg().content || "..."}
                      selectable
                      options={msg().streaming ? { streaming: true } : undefined}
                      classes={{
                        paragraph: "text-sm leading-6 text-foreground",
                        code: "rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground",
                      }}
                    />
                  </View>
                )}
              </Each>
            </View>
          </Scroll>

          {/* Composer */}
          <View class="border-t border-border bg-surface-inset px-6 py-3">
            <View class="w-full max-w-[780px] self-center flex-row items-center gap-2 rounded-(--radius-card) border border-input bg-card p-2">
              <Input
                testID="ai-chat-input"
                value={draft()}
                onChange={({ value }) => draft.set(value)}
                placeholder={
                  activeAiProvider().configured
                    ? `Ask about ${proj().name} (${proj().folderPath})...`
                    : "Wire AiChatProvider in src/ai/provider.ts to enable live replies..."
                }
                returnKeyType="send"
                onSubmit={submit}
                accessibilityLabel="AI chat message"
                class="h-8 flex-1 px-2 text-sm text-foreground placeholder:text-muted-foreground"
              />
              <Button
                testID="ai-chat-send-btn"
                variant="primary"
                size="sm"
                label="Send"
                disabled={!draft().trim()}
                onPress={submit}
              />
            </View>
          </View>
        </View>
      )}
    </If>
  );
}

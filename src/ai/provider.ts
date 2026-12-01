import type { ChatMessage, Machine, Project } from "../store/types";

export interface AiChatContext {
  project: Project;
  machine: Machine;
  folderPath: string;
  messages: ChatMessage[];
  abortSignal: AbortSignal;
}

export type AiStreamEvent =
  | { type: "delta"; text: string }
  | { type: "status"; text: string }
  | { type: "done" }
  | { type: "error"; message: string };

/**
 * Provider interface for wiring Outpost's project chat view to an internal
 * AI tool, CLI bridge, or HTTP endpoint.
 */
export interface AiChatProvider {
  id: string;
  name: string;
  description: string;
  configured: boolean;
  sendMessage(context: AiChatContext): AsyncIterable<AiStreamEvent>;
}

export const unconfiguredProvider: AiChatProvider = {
  id: "unconfigured",
  name: "No AI provider connected",
  description:
    "Implement AiChatProvider in src/ai/provider.ts and register it via registerAiProvider() to connect your work AI tool.",
  configured: false,
  async *sendMessage(context) {
    yield {
      type: "error",
      message: `No AI chat tool is wired yet. Implement AiChatProvider in src/ai/provider.ts to send prompts for "${context.project.name}".`,
    };
  },
};

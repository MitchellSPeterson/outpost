import { signal } from "nsh";
import { type AiChatProvider, unconfiguredProvider } from "./provider";

const providerSignal = signal<AiChatProvider>(unconfiguredProvider);

/** Currently active AI chat provider (read reactively by the workspace UI). */
export const activeAiProvider = () => providerSignal();

/** Registers a work AI provider implementation for project chat threads. */
export function registerAiProvider(provider: AiChatProvider) {
  providerSignal.set(provider);
}

/** Resets the provider registry back to the unconfigured placeholder state. */
export function resetAiProvider() {
  providerSignal.set(unconfiguredProvider);
}

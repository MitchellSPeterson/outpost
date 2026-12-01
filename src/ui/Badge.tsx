import { Text, View } from "nsh";

export type BadgeTone = "neutral" | "connected" | "connecting" | "error" | "ai";

const BADGE_BG: Record<BadgeTone, string> = {
  neutral: "bg-status-idle-tint",
  connected: "bg-status-connected-tint",
  connecting: "bg-status-connecting-tint",
  error: "bg-status-error-tint",
  ai: "bg-ai-accent-tint",
};

const BADGE_TEXT: Record<BadgeTone, string> = {
  neutral: "text-status-idle",
  connected: "text-status-connected",
  connecting: "text-status-connecting",
  error: "text-status-error",
  ai: "text-ai-accent",
};

const DOT_BG: Record<BadgeTone, string> = {
  neutral: "bg-status-idle",
  connected: "bg-status-connected",
  connecting: "bg-status-connecting",
  error: "bg-status-error",
  ai: "bg-ai-accent",
};

export function Badge(props: {
  label: string;
  tone?: BadgeTone;
  dot?: boolean;
}) {
  const tone = () => props.tone ?? "neutral";
  return (
    <View
      class={`flex-row items-center gap-1.5 rounded-(--radius-pill) px-2 py-0.5 ${BADGE_BG[tone()]}`}
    >
      <If when={props.dot}>
        <View class={`size-1.5 rounded-full ${DOT_BG[tone()]}`} />
      </If>
      <Text class={`text-[11px] font-medium ${BADGE_TEXT[tone()]}`}>
        {props.label}
      </Text>
    </View>
  );
}

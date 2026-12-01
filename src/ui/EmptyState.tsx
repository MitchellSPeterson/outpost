import { type JSX, Text, View } from "nsh";
import { Button } from "./Button";
import { Icon, type IconName } from "./Icons";

export function EmptyState(props: {
  icon: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  secondary?: JSX.Element;
}) {
  return (
    <View class="flex-1 items-center justify-center p-8">
      <View class="w-full max-w-[420px] items-center gap-3 rounded-(--radius-card) border border-border bg-card p-6">
        <View class="size-10 items-center justify-center rounded-(--radius) border border-border bg-muted">
          <Icon name={props.icon} size={18} tone="muted-foreground" />
        </View>
        <View class="items-center gap-1">
          <Text class="text-sm font-semibold text-foreground">{props.title}</Text>
          <Text class="text-center text-xs leading-5 text-muted-foreground">
            {props.description}
          </Text>
        </View>
        <If when={props.actionLabel && props.onAction}>
          <View class="flex-row items-center gap-2 pt-1">
            <Button
              variant="primary"
              size="md"
              label={props.actionLabel}
              onPress={props.onAction}
            />
            {props.secondary}
          </View>
        </If>
      </View>
    </View>
  );
}

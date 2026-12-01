import { type JSX, platform, Text, View } from "nsh";
import { Dialog as BaseDialog } from "nsh/base";

export function Dialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  widthClass?: string;
  children: JSX.Element;
  footer?: JSX.Element;
}) {
  return (
    <BaseDialog
      open={props.open}
      onOpenChange={(e) => props.onOpenChange(e.open)}
      accessibilityLabel={props.title}
      accessibilityDescription={props.description}
      animation="fade"
      backdropClass={platform.desktop ? "bg-transparent" : "bg-foreground/20"}
      class={`m-auto max-w-full gap-4 rounded-(--radius) border border-border bg-popover p-5 shadow-lg ${props.widthClass ?? "w-[460px]"}`}
    >
      <View class="gap-1">
        <Text role="header" class="text-base font-semibold text-popover-foreground">
          {props.title}
        </Text>
        <If when={props.description}>
          <Text class="text-xs leading-4 text-muted-foreground">
            {props.description}
          </Text>
        </If>
      </View>
      <View class="gap-3">{props.children}</View>
      <If when={props.footer}>
        <View class="flex-row items-center justify-end gap-2 pt-1">
          {props.footer}
        </View>
      </If>
    </BaseDialog>
  );
}

import { type JSX, split, Text } from "nsh";
import { Button as BaseButton, type ButtonProps as BaseButtonProps } from "nsh/base";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md" | "icon";

export interface AppButtonProps extends Omit<BaseButtonProps, "children"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  label?: string;
  children?: JSX.Element;
}

const VARIANT_BOX: Record<ButtonVariant, string> = {
  primary:
    "bg-primary hover:opacity-90 active:opacity-85",
  secondary:
    "border border-border bg-secondary hover:bg-hover active:bg-active",
  ghost:
    "bg-transparent hover:bg-hover active:bg-active",
  danger:
    "bg-destructive hover:opacity-90 active:opacity-85",
};

const VARIANT_TEXT: Record<ButtonVariant, string> = {
  primary: "text-primary-foreground font-medium",
  secondary: "text-secondary-foreground font-medium",
  ghost: "text-foreground font-medium",
  danger: "text-destructive-foreground font-medium",
};

const SIZE_BOX: Record<ButtonSize, string> = {
  xs: "h-6 px-2 rounded-(--radius-control) gap-1",
  sm: "h-7 px-2.5 rounded-(--radius-control) gap-1.5",
  md: "h-8 px-3.5 rounded-(--radius-control) gap-2",
  icon: "size-7 rounded-(--radius-control)",
};

const SIZE_TEXT: Record<ButtonSize, string> = {
  xs: "text-xs",
  sm: "text-xs",
  md: "text-sm",
  icon: "text-xs",
};

export function Button(props: AppButtonProps) {
  const [own, rest] = split(props, [
    "variant",
    "size",
    "label",
    "children",
    "class",
  ]);
  const variant = () => own.variant ?? "secondary";
  const size = () => own.size ?? "sm";

  return (
    <BaseButton
      {...rest}
      class={`flex-row items-center justify-center transition-colors active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-45 ${VARIANT_BOX[variant()]} ${SIZE_BOX[size()]} ${own.class ?? ""}`}
    >
      <If when={own.children} else={
        <Text class={`${SIZE_TEXT[size()]} ${VARIANT_TEXT[variant()]}`}>
          {own.label ?? ""}
        </Text>
      }>
        {own.children}
      </If>
    </BaseButton>
  );
}

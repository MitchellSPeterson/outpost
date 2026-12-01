import { Text, View } from "nsh";
import { Input, type InputProps } from "nsh/base";

export interface FieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  helper?: string;
  error?: string | null;
  testID?: string;
  autoCapitalize?: InputProps["autoCapitalize"];
  autoCorrect?: boolean;
  returnKeyType?: InputProps["returnKeyType"];
  onSubmit?: () => void;
}

export function Field(props: FieldProps) {
  return (
    <View class="gap-1.5">
      <Text class="text-xs font-medium text-foreground">{props.label}</Text>
      <Input
        testID={props.testID}
        value={props.value}
        onChange={({ value }) => props.onChange(value)}
        placeholder={props.placeholder}
        autoCapitalize={props.autoCapitalize ?? "none"}
        autoCorrect={props.autoCorrect ?? false}
        returnKeyType={props.returnKeyType ?? "next"}
        onSubmit={props.onSubmit}
        accessibilityLabel={props.label}
        class="h-9 rounded-(--radius-control) border border-input bg-card px-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:border-ring"
        classList={{ "border-destructive": Boolean(props.error) }}
      />
      <If when={props.error} else={
        <If when={props.helper}>
          <Text class="text-xs text-muted-foreground">{props.helper}</Text>
        </If>
      }>
        <Text class="text-xs text-destructive">{props.error}</Text>
      </If>
    </View>
  );
}

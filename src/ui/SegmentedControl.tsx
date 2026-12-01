import { Text } from "nsh";
import { Tab, Tabs } from "nsh/base";

export interface SegmentOption<T extends string> {
  value: T;
  label: string;
  testID?: string;
}

export function SegmentedControl<T extends string>(props: {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
}) {
  return (
    <Tabs
      orientation="horizontal"
      accessibilityLabel={props.accessibilityLabel}
      indicatorClass="inset-y-0.5 rounded-(--radius-control) bg-card shadow-xs"
      class="flex-row items-center rounded-(--radius) border border-border bg-muted p-0.5"
    >
      <Each of={props.options} key={(opt) => opt.value}>
        {(opt) => (
          <Tab
            testID={opt().testID}
            selected={props.value === opt().value}
            onPress={() => props.onChange(opt().value)}
            class="group h-6 flex-row items-center justify-center rounded-(--radius-control) px-2.5 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Text class="text-xs font-medium text-muted-foreground group-selected:text-foreground">
              {opt().label}
            </Text>
          </Tab>
        )}
      </Each>
    </Tabs>
  );
}

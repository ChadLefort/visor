import { Label, RadioGroup, Text } from 'react-aria-components';
import type { RadioGroupProps } from 'react-aria-components';

import { Segment } from './controls';

type SegmentedProps<T extends string> = Pick<
  RadioGroupProps,
  'aria-label' | 'className' | 'isDisabled' | 'name'
> & {
  'data-setting-id'?: string;
  label?: string;
  description?: string;
  options: readonly { id: T; label: string }[];
  value: T | undefined;
  onChange: (value: T) => void;
};

export const Segmented = <T extends string>({
  label,
  description,
  options,
  value,
  onChange,
  className = label ? 'field' : undefined,
  ...group
}: SegmentedProps<T>) => (
  <RadioGroup
    {...group}
    className={className}
    orientation="horizontal"
    value={value ?? null}
    onChange={(chosen) => {
      const option = options.find((item) => item.id === chosen);

      if (option) onChange(option.id);
    }}
  >
    {label && <Label>{label}</Label>}
    <div className="segmented">
      {options.map((option) => (
        <Segment key={option.id} value={option.id}>
          {option.label}
        </Segment>
      ))}
    </div>
    {description && <Text slot="description">{description}</Text>}
  </RadioGroup>
);

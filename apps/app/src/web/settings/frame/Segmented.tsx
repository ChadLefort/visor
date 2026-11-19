import { Segment } from '@visor/ui/controls';
import { Label, RadioGroup } from 'react-aria-components';

type Option<T extends string> = { id: T; label: string };

type SegmentedProps<T extends string> = {
  label: string;
  options: readonly Option<T>[];
  /** None when the current value is none of the options. */
  value: T | undefined;
  onChange: (value: T) => void;
  disabled: boolean;
  /** In a row beside other controls, named for screen readers only. */
  inline?: boolean;
};

/** One choice of a few, as the app's segmented control. */
export const Segmented = <T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  inline = false,
}: SegmentedProps<T>) => (
  <RadioGroup
    className={inline ? 'frame-segmented-inline' : 'field'}
    aria-label={inline ? label : undefined}
    orientation="horizontal"
    value={value ?? null}
    onChange={(chosen) => {
      const option = options.find((item) => item.id === chosen);

      if (option) onChange(option.id);
    }}
    isDisabled={disabled}
    data-setting-field
  >
    {!inline && <Label>{label}</Label>}
    <div className="segmented">
      {options.map((option) => (
        <Segment key={option.id} value={option.id}>
          {option.label}
        </Segment>
      ))}
    </div>
  </RadioGroup>
);

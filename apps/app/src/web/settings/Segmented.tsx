import type { ReactNode } from 'react';
import { Label, Radio, RadioGroup, Text } from 'react-aria-components';

type Option<T extends string> = { id: T; label: string };

type SegmentedProps<T extends string> = {
  label: string;
  options: readonly Option<T>[];
  /** None when the current value is none of the options. */
  value: T | undefined;
  onChange: (value: T) => void;
  disabled: boolean;
  /** The id Settings search opens it by. */
  setting?: string;
  /** The field's name, the setting's id unless it differs. */
  name?: string;
  description?: ReactNode;
  /**
   * The frame settings' layout: in a row beside other controls, named for screen readers only, with
   * the tighter segments frame-settings.css gives it.
   */
  inline?: boolean;
};

/** One choice of a few, as the app's segmented control. */
export const Segmented = <T extends string>({
  label,
  options,
  value,
  onChange,
  disabled,
  setting,
  name = setting,
  description,
  inline = false,
}: SegmentedProps<T>) => (
  <RadioGroup
    className={inline ? 'frame-segmented-inline' : 'field'}
    aria-label={inline ? label : undefined}
    name={name}
    data-setting-id={setting}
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
        <Radio key={option.id} className="segment" value={option.id}>
          {option.label}
        </Radio>
      ))}
    </div>
    {description && <Text slot="description">{description}</Text>}
  </RadioGroup>
);

import { MAX_PORT, MIN_MANAGED_PORT } from '@visor/shared/network';
import { SETTINGS } from '@visor/shared/settings';
import { UnitNumberField } from '@visor/ui/UnitNumberField';
import { type FC, useState } from 'react';

import type { SettingsGroupProps } from './draft';
import { changePortRange, portCount, portRangeProblem } from './port-range';
import { RangeField } from './RangeField';

export const PortSettings: FC<SettingsGroupProps> = (group) => (
  <fieldset className="settings-section">
    <legend>Ports</legend>
    <p className="settings-section-description">
      Dev servers get ports from this range, up to 1,000.
    </p>
    <PortRangeFields {...group} />
  </fieldset>
);

const DEFAULT_RANGE = SETTINGS.managedPortRange.default;

const SIDES = { start: 'min', end: 'max' } as const;

type Side = 'min' | 'max';

type PortFieldProps = SettingsGroupProps & {
  side: Side;
  invalid: boolean;
  describedBy: string | undefined;
  onBlur: () => void;
};

const PortField: FC<PortFieldProps> = ({
  side,
  invalid,
  describedBy,
  onBlur,
  value,
  onChange,
  disabled,
}) => (
  <UnitNumberField
    label={side === 'min' ? 'First port' : 'Last port'}
    labelHidden
    name={side === 'min' ? 'managedPortMin' : 'managedPortMax'}
    data-setting-id={`managedPortRange.${side}`}
    placeholder={String(DEFAULT_RANGE[side])}
    value={value.managedPortRange?.[side] ?? Number.NaN}
    onChange={(port) =>
      onChange({ managedPortRange: changePortRange(value.managedPortRange, side, port) })
    }
    isDisabled={disabled}
    isInvalid={invalid}
    onBlur={onBlur}
    aria-describedby={describedBy}
    minValue={MIN_MANAGED_PORT}
    maxValue={MAX_PORT}
    step={1}
    formatOptions={{ useGrouping: false }}
    data-setting-field
  />
);

// A missing end is the one to fix; otherwise the problem is in both.
const invalidSide = (range: SettingsGroupProps['value']['managedPortRange'], side: Side) =>
  Boolean(portRangeProblem(range)) &&
  (Number.isNaN(range?.[side]) || !Number.isNaN(range?.[side === 'min' ? 'max' : 'min']));

const typedPort = (text: string) => (/^\d+$/.test(text.trim()) ? Number(text) : Number.NaN);

const portsText = (count: number) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'port' : 'ports'}`;

// The count follows what's typed; the problem waits for a field to take its value, on blur or Enter.
const PortRangeFields: FC<SettingsGroupProps> = (group) => {
  const saved = group.value.managedPortRange;

  const [typing, setTyping] = useState<Record<Side, number | undefined>>({
    min: undefined,
    max: undefined,
  });

  const problem = portRangeProblem(saved);

  const shown = {
    min: typing.min ?? saved?.min ?? Number.NaN,
    max: typing.max ?? saved?.max ?? Number.NaN,
  };

  const count = portCount(shown);

  const field = (side: Side) => (describedBy: string | undefined) => (
    <PortField
      {...group}
      side={side}
      invalid={invalidSide(saved, side)}
      describedBy={describedBy}
      onBlur={() => setTyping((current) => ({ ...current, [side]: undefined }))}
    />
  );

  return (
    <RangeField
      label="Port range"
      start={field('min')}
      end={field('max')}
      summary={count === undefined ? undefined : portsText(count)}
      error={problem}
      onType={(end, text) =>
        setTyping((current) => ({ ...current, [SIDES[end]]: typedPort(text) }))
      }
    />
  );
};

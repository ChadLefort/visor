import { MAX_MANAGED_PORTS, MAX_PORT, MIN_MANAGED_PORT } from '@visor/shared/network';
import { SETTINGS } from '@visor/shared/settings/settings';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import { useId } from 'react';
import type { FC } from 'react';

import { changePortRange, portCount, portRangeProblem } from './draft';
import type { SettingsGroupProps } from './draft';

export const PortSettings: FC<SettingsGroupProps> = (group) => (
  <fieldset className="settings-section">
    <legend>Ports</legend>
    <p className="settings-section-description">
      Up to {MAX_MANAGED_PORTS.toLocaleString('en-US')} ports.
    </p>
    <PortRangeFields {...group} />
  </fieldset>
);

const DEFAULT_RANGE = SETTINGS.managedPortRange.default;

type Side = 'min' | 'max';

type PortFieldProps = SettingsGroupProps & {
  side: Side;
  invalid: boolean;
  describedBy: string | undefined;
};

const PortField: FC<PortFieldProps> = ({
  side,
  invalid,
  describedBy,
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
    aria-describedby={describedBy}
    minValue={MIN_MANAGED_PORT}
    maxValue={MAX_PORT}
    step={1}
    formatOptions={{ useGrouping: false }}
  />
);

const invalidSide = (range: SettingsGroupProps['value']['managedPortRange'], side: Side) =>
  Boolean(portRangeProblem(range)) &&
  (Number.isNaN(range?.[side]) || !Number.isNaN(range?.[side === 'min' ? 'max' : 'min']));

const portsText = (count: number) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? 'port' : 'ports'}`;

const PortRangeFields: FC<SettingsGroupProps> = (group) => {
  const range = group.value.managedPortRange;
  const ids = { label: useId(), count: useId(), problem: useId() };
  const count = range && portCount(range);
  const problem = portRangeProblem(range);

  const describedBy =
    [count !== undefined && ids.count, problem && ids.problem].filter(Boolean).join(' ') ||
    undefined;

  const field = (side: Side) => (
    <div className="range-field-end">
      <PortField
        {...group}
        side={side}
        invalid={invalidSide(range, side)}
        describedBy={describedBy}
      />
    </div>
  );

  return (
    <div role="group" className="field range-field" aria-labelledby={ids.label}>
      <span id={ids.label} className="field-label">
        Port range
      </span>
      <div className="range-field-row">
        {field('min')}
        <span className="range-field-to" aria-hidden="true">
          to
        </span>
        {field('max')}
        {count !== undefined && (
          <span id={ids.count} className="range-field-summary">
            {portsText(count)}
          </span>
        )}
      </div>
      {problem && (
        <span id={ids.problem} className="field-error" role="alert">
          {problem}
        </span>
      )}
    </div>
  );
};

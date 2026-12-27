import type { FC } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

type CronSwitchProps = {
  name: string;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (enabled: boolean) => void;
};

export const CronSwitch: FC<CronSwitchProps> = ({ name, ...props }) => (
  <SwitchField aria-label={`Run ${name} on schedule`} {...props}>
    <SwitchButton className="switch">
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
  </SwitchField>
);

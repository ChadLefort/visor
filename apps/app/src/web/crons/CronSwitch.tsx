import { Switch } from '@visor/ui/controls/Switch';
import type { FC } from 'react';

type CronSwitchProps = {
  name: string;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (enabled: boolean) => void;
};

export const CronSwitch: FC<CronSwitchProps> = ({ name, ...props }) => (
  <Switch aria-label={`Run ${name} on schedule`} {...props} />
);

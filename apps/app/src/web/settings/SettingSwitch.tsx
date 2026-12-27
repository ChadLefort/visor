import type { FC, ReactNode } from 'react';
import { SwitchButton, SwitchField } from 'react-aria-components';

import './assets/setting-switch.css';

type SettingSwitchProps = {
  label: string;
  description?: ReactNode;
  settingId?: string;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (on: boolean) => void;
};

export const SettingSwitch: FC<SettingSwitchProps> = ({
  label,
  description,
  settingId,
  ...field
}) => (
  <SwitchField {...field}>
    <SwitchButton className="switch" data-setting-id={settingId}>
      <span className="settings-switch-label">
        <strong>{label}</strong>
        {description && <span>{description}</span>}
      </span>
      <span className="switch-track" aria-hidden="true" />
    </SwitchButton>
  </SwitchField>
);

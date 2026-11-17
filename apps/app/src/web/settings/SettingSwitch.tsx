import type { FC, ReactNode } from 'react';
import { Switch, type SwitchProps } from 'react-aria-components';

type SettingSwitchProps = Omit<SwitchProps, 'className' | 'children'> & {
  /** The id Settings search opens it by. */
  setting?: string;
  label: ReactNode;
  description?: ReactNode;
};

/** A setting's switch, with its label where Settings search finds and focuses it. */
export const SettingSwitch: FC<SettingSwitchProps> = ({
  setting,
  label,
  description,
  ...props
}) => (
  <Switch className="switch" {...props} data-setting-id={setting} data-setting-field>
    <span className="settings-switch-label" data-setting-label>
      <strong>{label}</strong>
      {description && <span>{description}</span>}
    </span>
    <span className="switch-track" aria-hidden="true" />
  </Switch>
);

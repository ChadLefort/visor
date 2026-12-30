import { MAX_SETTING_TEXT } from '@visor/shared/settings/settings';
import { Input } from '@visor/ui/controls/controls';
import type { FC, ReactNode } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import { optionalText } from './draft';
import type { SettingsGroupProps } from './draft';

type SettingTextProps = SettingsGroupProps & {
  name: 'host' | 'origin' | 'skillsRoot' | 'agentsRoot' | 'provider' | 'model' | 'chromeEndpoint';
  label: string;
  help?: ReactNode;
  required?: boolean;
  maxLength?: number;
  className?: string;
  standIn?: boolean;
};

export const SettingText: FC<SettingTextProps> = ({
  name,
  label,
  help,
  required = false,
  maxLength = MAX_SETTING_TEXT,
  className = 'field',
  standIn = false,
  value,
  onChange,
  disabled,
}) => (
  <TextField
    className={className}
    name={name}
    data-setting-id={standIn ? undefined : name}
    value={value[name] ?? ''}
    onChange={(text) => onChange({ [name]: required ? text : optionalText(text) })}
    isRequired={required}
    isDisabled={disabled}
    maxLength={maxLength}
  >
    {help ? (
      <div className="settings-control-help">
        <Label>{label}</Label>
        {help}
      </div>
    ) : (
      <Label>{label}</Label>
    )}
    <Input />
    <FieldError />
  </TextField>
);

import { MAX_PORT } from '@visor/shared/network';
import { MAX_HOST, MAX_SETTING_TEXT } from '@visor/shared/settings/settings';
import { Input } from '@visor/ui/controls/controls';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import { HelpTip } from '~/web/settings/HelpTip';

import type { SettingsGroupProps } from './draft';

export const GeneralSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <fieldset className="settings-section">
    <legend>Network</legend>
    <div className="settings-control-help">
      <p className="settings-section-description">Connection changes require a restart.</p>
      <HelpTip label="About network access">
        127.0.0.1 keeps Visor on this computer. Other devices need your password and HTTPS.
      </HelpTip>
    </div>
    <div className="settings-fields">
      <TextField
        className="field"
        name="host"
        data-setting-id="host"
        value={value.host}
        onChange={(host) => onChange({ host })}
        isRequired
        isDisabled={disabled}
        maxLength={MAX_HOST}
      >
        <Label>Listen address</Label>
        <Input />
        <FieldError />
      </TextField>
      <UnitNumberField
        label="Port"
        name="port"
        data-setting-id="port"
        value={value.port}
        onChange={(port) => onChange({ port })}
        isRequired
        isDisabled={disabled}
        minValue={1}
        maxValue={MAX_PORT}
        step={1}
        formatOptions={{ useGrouping: false }}
      />
      <TextField
        className="field settings-field-wide"
        name="origin"
        data-setting-id="origin"
        value={value.origin}
        onChange={(origin) => onChange({ origin })}
        isRequired
        isDisabled={disabled}
        maxLength={MAX_SETTING_TEXT}
      >
        <Label>Browser address</Label>
        <Input />
        <FieldError />
      </TextField>
    </div>
  </fieldset>
);

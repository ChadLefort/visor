import { MAX_PORT } from '@visor/shared/network';
import { Input } from '@visor/ui/controls';
import { UnitNumberField } from '@visor/ui/UnitNumberField';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import { HelpTip } from '@/web/shared/HelpTip';

import type { SettingsGroupProps } from './draft';

export const NetworkSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <fieldset className="settings-section">
    <legend>Network</legend>
    <div className="settings-control-help">
      <p className="settings-section-description">Connection changes require a restart.</p>
      <HelpTip label="About network access">
        127.0.0.1 keeps access on this computer. Other devices need your password; use HTTPS for
        network access. Saving does not change the active listener.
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
        maxLength={253}
        data-setting-field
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
        data-setting-field
      />
      <TextField
        className="field settings-field-wide"
        name="origin"
        data-setting-id="origin"
        value={value.origin}
        onChange={(origin) => onChange({ origin })}
        isRequired
        isDisabled={disabled}
        maxLength={4096}
        data-setting-field
      >
        <Label>Browser address</Label>
        <Input />
        <FieldError />
      </TextField>
    </div>
  </fieldset>
);

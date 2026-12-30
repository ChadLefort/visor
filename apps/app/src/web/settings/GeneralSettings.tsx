import { MAX_PORT } from '@visor/shared/network';
import { MAX_HOST } from '@visor/shared/settings/settings';
import { UnitNumberField } from '@visor/ui/forms/UnitNumberField';
import type { FC } from 'react';

import { HelpTip } from '~/web/settings/HelpTip';

import type { SettingsGroupProps } from './draft';
import { SettingText } from './SettingText';

export const GeneralSettings: FC<SettingsGroupProps> = (group) => {
  const { value, onChange, disabled } = group;

  return (
    <fieldset className="settings-section">
      <legend>Network</legend>
      <div className="settings-control-help">
        <p className="settings-section-description">Connection changes require a restart.</p>
        <HelpTip label="About network access">
          127.0.0.1 keeps Visor on this computer. Other devices need your password and HTTPS.
        </HelpTip>
      </div>
      <div className="settings-fields">
        <SettingText {...group} name="host" label="Listen address" maxLength={MAX_HOST} required />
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
        <SettingText
          {...group}
          className="field settings-field-wide"
          name="origin"
          label="Browser address"
          required
        />
      </div>
    </fieldset>
  );
};

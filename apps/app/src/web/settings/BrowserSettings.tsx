import { Input } from '@visor/ui/controls';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import { HelpTip } from '@/web/shared/HelpTip';

import type { SettingsGroupProps } from './draft';
import { optionalText } from './prepare-settings';

export const BrowserSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <fieldset className="settings-section">
    <legend>Browser</legend>
    <p className="settings-section-description">
      Lets Visor use a Chrome that's already running. The desktop app uses its own pane.
    </p>
    <TextField
      className="field"
      name="chromeEndpoint"
      data-setting-id="chromeEndpoint"
      value={value.chromeEndpoint ?? ''}
      onChange={(chromeEndpoint) => onChange({ chromeEndpoint: optionalText(chromeEndpoint) })}
      isDisabled={disabled}
      maxLength={4096}
      data-setting-field
    >
      <div className="settings-control-help">
        <Label>Chrome debugging address (optional)</Label>
        <HelpTip label="About Chrome access">
          Loopback HTTP(S) CDP origin, without credentials, a path, query or fragment. Requires
          Chrome running with remote debugging. Saving never launches Chrome.
        </HelpTip>
      </div>
      <Input />
      <FieldError />
    </TextField>
  </fieldset>
);

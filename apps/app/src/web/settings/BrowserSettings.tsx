import { MAX_SETTING_TEXT } from '@visor/shared/settings/settings';
import { Input } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { FieldError, Label, SwitchButton, SwitchField, TextField } from 'react-aria-components';

import { lendPaneLabel } from '~/web/browser/this-computer';
import { HelpTip } from '~/web/settings/HelpTip';
import { useOwnWindow } from '~/web/shared/desktop-bridge';

import { ABOUT, CHROME_ADDRESS_LABEL, LINKED_PANE_ABOUT } from './browser-words';
import { optionalText } from './draft';
import type { SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

type SwitchProps = Pick<SettingsGroupProps, 'value' | 'disabled'>;

const ChromeLabel: FC = () => (
  <div className="settings-control-help">
    <Label>{CHROME_ADDRESS_LABEL}</Label>
    <HelpTip label="About Chrome access">
      The CDP address of a Chrome on this computer running with remote debugging, like
      http://127.0.0.1:9222 with no path. Saving never launches Chrome.
    </HelpTip>
  </div>
);

const LinkedPaneSwitch: FC<SwitchProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <SwitchField
      isSelected={value.linkedBrowserPane === true}
      onChange={(on) =>
        changes.set(
          'linkedBrowserPane',
          on || undefined,
          turnFailure(on, 'the browser pane for linked instances'),
        )
      }
      isDisabled={disabled}
    >
      <SwitchButton className="switch" data-setting-id="linkedBrowserPane">
        <span className="settings-switch-label">
          <strong>{lendPaneLabel()}</strong>
          <span>{LINKED_PANE_ABOUT}</span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
  );
};

const LinkedPane: FC<SwitchProps> = (props) =>
  useOwnWindow() ? <LinkedPaneSwitch {...props} /> : null;

export const BrowserSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <fieldset className="settings-section">
    <legend>Browser</legend>
    <p className="settings-section-description">{ABOUT}</p>
    <TextField
      className="field"
      name="chromeEndpoint"
      data-setting-id="chromeEndpoint"
      value={value.chromeEndpoint ?? ''}
      onChange={(chromeEndpoint) => onChange({ chromeEndpoint: optionalText(chromeEndpoint) })}
      isDisabled={disabled}
      maxLength={MAX_SETTING_TEXT}
    >
      <ChromeLabel />
      <Input />
      <FieldError />
    </TextField>
    <LinkedPane value={value} disabled={disabled} />
  </fieldset>
);

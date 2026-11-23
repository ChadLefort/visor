import { Input } from '@visor/ui/controls';
import type { FC } from 'react';
import { FieldError, Label, Switch, TextField } from 'react-aria-components';

import { lendPaneLabel } from '@/web/browser/this-computer';
import { useOwnWindow } from '@/web/shared/desktop-bridge';
import { HelpTip } from '@/web/shared/HelpTip';

import { ABOUT, LINKED_PANE_ABOUT } from './browser-words';
import { optionalText, type SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

type SwitchProps = Pick<SettingsGroupProps, 'value' | 'disabled'>;

const ChromeLabel: FC = () => (
  <div className="settings-control-help">
    <Label>Chrome debugging address (optional)</Label>
    <HelpTip label="About Chrome access">
      Loopback HTTP(S) CDP origin, without credentials, a path, query or fragment. Requires Chrome
      running with remote debugging. Saving never launches Chrome.
    </HelpTip>
  </div>
);

const LinkedPaneSwitch: FC<SwitchProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();

  return (
    <Switch
      className="switch"
      data-setting-id="linkedBrowserPane"
      isSelected={value.linkedBrowserPane === true}
      onChange={(on) =>
        changes.set(
          'linkedBrowserPane',
          on || undefined,
          turnFailure(on, 'the browser pane for linked instances'),
        )
      }
      isDisabled={disabled}
      data-setting-field
    >
      <span className="settings-switch-label" data-setting-label>
        <strong>{lendPaneLabel()}</strong>
        <span>{LINKED_PANE_ABOUT}</span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

// The pane is in the desktop window, so only this computer's own page there offers it.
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
      maxLength={4096}
      data-setting-field
    >
      <ChromeLabel />
      <Input />
      <FieldError />
    </TextField>
    <LinkedPane value={value} disabled={disabled} />
  </fieldset>
);

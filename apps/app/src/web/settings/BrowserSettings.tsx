import { Input } from '@visor/ui/controls';
import { isMac } from '@visor/ui/keys/keymap';
import type { FC } from 'react';
import { FieldError, Label, Switch, TextField } from 'react-aria-components';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { HelpTip } from '@/web/shared/HelpTip';

import { optionalText, type SettingsGroupProps } from './draft';
import { turnFailure, useSettingChanges } from './setting-changes';

type SwitchProps = Pick<SettingsGroupProps, 'value' | 'disabled'>;

const LinkedPaneSwitch: FC<SwitchProps> = ({ value, disabled }) => {
  const changes = useSettingChanges();
  const computer = isMac() ? 'this Mac' : 'this computer';

  return (
    <Switch
      className="switch"
      name="linkedBrowserPane"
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
        <strong>Let linked instances use {computer}'s browser pane</strong>
        <span>
          A chat on a linked instance, open in this window, can show and drive a pane here. Each
          instance and chat gets its own sign-ins.
        </span>
      </span>
      <span className="switch-track" aria-hidden="true" />
    </Switch>
  );
};

// The pane is in the desktop window, so only this computer's own page there offers it.
const LinkedPane: FC<SwitchProps> = (props) =>
  useDesktopRestart() ? <LinkedPaneSwitch {...props} /> : null;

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
    <LinkedPane value={value} disabled={disabled} />
  </fieldset>
);

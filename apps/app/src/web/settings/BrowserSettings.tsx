import { MAX_SETTING_TEXT } from '@visor/shared/settings/settings';
import { Input } from '@visor/ui/controls/controls';
import type { FC } from 'react';
import { FieldError, Label, TextField } from 'react-aria-components';

import { NewTabSettings } from '~/web/browser/new-tab/NewTabSettings';
import { SearchEngineSection } from '~/web/browser/search/SearchEngineSection';
import { HelpTip } from '~/web/settings/HelpTip';

import { ABOUT, CHROME_ADDRESS_LABEL } from './browser-words';
import { optionalText } from './draft';
import type { SettingsGroupProps } from './draft';

const ChromeLabel: FC = () => (
  <div className="settings-control-help">
    <Label>{CHROME_ADDRESS_LABEL}</Label>
    <HelpTip label="About Chrome access">
      A Chrome running with remote debugging, like http://127.0.0.1:9222 with no path.
    </HelpTip>
  </div>
);

export const BrowserSettings: FC<SettingsGroupProps> = ({ value, onChange, disabled }) => (
  <>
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
    </fieldset>
    <SearchEngineSection disabled={disabled} />
    <NewTabSettings disabled={disabled} />
  </>
);

import type { FC } from 'react';

import { NewTabSettings } from '~/web/browser/new-tab/NewTabSettings';
import { SearchEngineSection } from '~/web/browser/search/SearchEngineSection';
import { HelpTip } from '~/web/settings/HelpTip';

import { ABOUT, CHROME_ADDRESS_LABEL } from './browser-words';
import type { SettingsGroupProps } from './draft';
import { SettingText } from './SettingText';

export const BrowserSettings: FC<SettingsGroupProps> = (group) => (
  <>
    <fieldset className="settings-section">
      <legend>Browser</legend>
      <p className="settings-section-description">{ABOUT}</p>
      <SettingText
        {...group}
        name="chromeEndpoint"
        label={CHROME_ADDRESS_LABEL}
        help={
          <HelpTip label="About Chrome access">
            A Chrome running with remote debugging, like http://127.0.0.1:9222 with no path.
          </HelpTip>
        }
      />
    </fieldset>
    <SearchEngineSection disabled={group.disabled} />
    <NewTabSettings disabled={group.disabled} />
  </>
);

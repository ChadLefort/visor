import { Bone } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { NewTabSettings } from '~/web/browser/new-tab/NewTabSettings';
import { SearchEngineSection } from '~/web/browser/search/SearchEngineSection';
import { lendPaneLabel } from '~/web/browser/this-computer';
import { useOwnWindow } from '~/web/shared/desktop-bridge';

import { ABOUT, CHROME_ADDRESS_LABEL } from './browser-words';

export const BrowserBones: FC = () => (
  <>
    <fieldset className="settings-section">
      <legend>Browser</legend>
      <p className="settings-section-description">{ABOUT}</p>
      <div className="field">
        <div className="settings-control-help">
          <span className="field-label">{CHROME_ADDRESS_LABEL}</span>
          <Bone width={28} height={28} />
        </div>
        <Bone height="var(--control-height)" className="bone-field" />
      </div>
      {useOwnWindow() && (
        <span className="switch">
          <span className="settings-switch-label">
            <strong>{lendPaneLabel()}</strong>
          </span>
          <Bone width={36} height={20} />
        </span>
      )}
    </fieldset>
    <SearchEngineSection disabled />
    <NewTabSettings disabled />
  </>
);

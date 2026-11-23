import { Bone } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { lendPaneLabel } from '@/web/browser/this-computer';
import { useOwnWindow } from '@/web/shared/desktop-bridge';

import { ABOUT, LINKED_PANE_ABOUT } from './browser-words';

/**
 * Browser while Settings loads: its words as they are, with bones for the address and its help, and
 * the linked pane's switch where this window offers it.
 */
export const BrowserBones: FC = () => (
  <fieldset className="settings-section">
    <legend>Browser</legend>
    <p className="settings-section-description">{ABOUT}</p>
    <div className="field">
      <div className="settings-control-help">
        <span className="field-label">Chrome debugging address (optional)</span>
        <Bone width={28} height={28} />
      </div>
      <Bone height="var(--control-height)" className="bone-field" />
    </div>
    {useOwnWindow() && (
      <span className="switch">
        <span className="settings-switch-label">
          <strong>{lendPaneLabel()}</strong>
          <span>{LINKED_PANE_ABOUT}</span>
        </span>
        <Bone width={36} height={20} />
      </span>
    )}
  </fieldset>
);

import { UPDATE_WORDS } from '@visor/shared/build/new-release';
import type { FC } from 'react';

import { useBackendEndsWithApp } from '~/web/shared/desktop-bridge';

export const WindowCloses: FC<{ running: boolean }> = ({ running }) => {
  const closes = useBackendEndsWithApp();

  return running && closes ? (
    <p className="settings-section-description">{UPDATE_WORDS.closes}</p>
  ) : null;
};

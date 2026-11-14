import { IMAGE_LOGIN } from '@visor/shared/setup';
import { hasFields, isBoolean, persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import { useDesktopRestart } from '@/web/commands/useDesktopMenu';
import { useModelLogins } from '@/web/settings/model-logins/api';
import { useMacPermissions } from '@/web/settings/permissions/permissions';
import { useCanChangeWindowLook } from '@/web/window-look/useWindowLook';

import { useBackground } from './background';
import { type SectionPlace, visibleSections } from './sections';

type ReadPlace = Pick<SectionPlace, 'background' | 'imageGeneration'>;

/**
 * The sections that wait on a read, as they were last time, so the list is whole from the first
 * paint. Most builds have both, so a first visit starts with them.
 */
const lastPlace = persistedStore<ReadPlace>({
  key: 'visor:settings:sections',
  defaults: { background: true, imageGeneration: true },
  accept: (value): value is ReadPlace =>
    hasFields<ReadPlace>(value, { background: isBoolean, imageGeneration: isBoolean }),
});

/**
 * The sections this page offers: the window's look only in the Mac app, running in the background
 * only on this computer's page where its backend offers it, and image generation where the build
 * has its sign-in. Until those reads land it offers what they said last time, and says it's
 * `pending`, so a section missing meanwhile isn't called unavailable.
 */
export const useVisibleSections = () => {
  const windowLook = useCanChangeWindowLook();
  const thisComputer = Boolean(useDesktopRestart());
  const backgroundRead = useBackground();
  const permissions = Boolean(useMacPermissions());
  const logins = useModelLogins();
  const last = useStore(lastPlace);
  const background = backgroundRead.data?.available;
  const imageGeneration = logins.data?.providers.some(({ id }) => id === IMAGE_LOGIN);

  useEffect(() => {
    if (background !== undefined) lastPlace.setState({ background });
  }, [background]);

  useEffect(() => {
    if (imageGeneration !== undefined) lastPlace.setState({ imageGeneration });
  }, [imageGeneration]);

  return {
    sections: visibleSections({
      windowLook,
      background: thisComputer && (background ?? last.background),
      permissions,
      imageGeneration: imageGeneration ?? last.imageGeneration,
    }),
    pending: logins.isPending || (thisComputer && backgroundRead.isPending),
  };
};

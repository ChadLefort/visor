import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { useModelLogins } from '~/web/settings/model-logins/api';
import { useMacPermissions } from '~/web/settings/permissions/permissions';
import { useBackendOutlivesApp } from '~/web/shared/desktop-bridge';
import { useCanChangeWindowLook } from '~/web/window-look/useWindowLook';

import { useBackground } from './background';
import { visibleSections } from './sections';
import type { SectionPlace } from './sections';

type ReadPlace = Pick<SectionPlace, 'background' | 'imageGeneration'>;

const lastPlace = persistedStore<ReadPlace>({
  key: 'visor:settings:sections',
  defaults: { background: true, imageGeneration: true },
  schema: z.object({
    background: z.optional(z.boolean()),
    imageGeneration: z.optional(z.boolean()),
  }),
});

export const useVisibleSections = () => {
  const windowLook = useCanChangeWindowLook();
  const keepsRunning = useBackendOutlivesApp();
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
      background: keepsRunning && (background ?? last.background),
      permissions,
      imageGeneration: imageGeneration ?? last.imageGeneration,
    }),
    pending: logins.isPending || (keepsRunning && backgroundRead.isPending),
  };
};

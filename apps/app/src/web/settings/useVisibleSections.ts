import { IMAGE_LOGIN } from '@visor/shared/setup/setup';
import { persistedStore } from '@visor/ui/state/persisted';
import { useEffect } from 'react';
import * as z from 'zod/mini';
import { useStore } from 'zustand';

import { useModelLogins } from '~/web/settings/model-logins/api';
import { useBackendOutlivesApp } from '~/web/shared/desktop-bridge';

import { useBackground } from './background';
import { visibleSections } from './sections';
import type { WebPlace } from './sections';

const lastPlace = persistedStore<WebPlace>({
  key: 'visor:settings:sections',
  defaults: { background: true, imageGeneration: true },
  schema: z.object({
    background: z.optional(z.boolean()),
    imageGeneration: z.optional(z.boolean()),
  }),
});

export const useVisibleSections = () => {
  const keepsRunning = useBackendOutlivesApp();
  const backgroundRead = useBackground();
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
      background: keepsRunning && (background ?? last.background),
      imageGeneration: imageGeneration ?? last.imageGeneration,
    }),
    pending: logins.isPending || (keepsRunning && backgroundRead.isPending),
  };
};

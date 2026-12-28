import { RELEASE_CHECK, UPDATE_WORDS } from '@visor/shared/build/new-release';
import { persistedStore } from '@visor/ui/state/persisted';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';
import type { FC } from 'react';
import * as z from 'zod/mini';

import { useAuthenticated } from '~/web/auth/queries';
import { useDashboardPart } from '~/web/data/dashboard';
import { inInstanceFrame } from '~/web/instances/frame';
import { useSettings } from '~/web/settings/useSettings';

import { useTakeUpdate } from './update-hooks';
import { UpdateOutcome } from './UpdateOutcome';

const announced = persistedStore({
  key: 'visor:updates:announced',
  defaults: { url: '' },
  schema: z.object({ url: z.optional(z.string()) }),
});

const Announcement: FC = () => {
  const release = useDashboardPart(({ newRelease }) => newRelease).data;
  const settings = useSettings().data?.settings;
  const isSetUp = settings && settings.setupComplete !== false;
  const takeUpdate = useTakeUpdate();

  useEffect(() => {
    if (!release || !isSetUp || inInstanceFrame()) return;

    if (announced.getState().url === release.url) return;

    announced.setState({ url: release.url });

    const { title, url, command, update } = release;

    toast.info(title, {
      link: { label: RELEASE_CHECK.link, href: url },
      stays: true,
      ...(update
        ? { action: { label: UPDATE_WORDS[update], onPress: () => takeUpdate(update) } }
        : { detail: command && `Update with ${command}` }),
    });
  }, [release, isSetUp, takeUpdate]);

  return null;
};

export const ReleaseToast: FC = () =>
  useAuthenticated() ? (
    <>
      <Announcement />
      <UpdateOutcome />
    </>
  ) : null;

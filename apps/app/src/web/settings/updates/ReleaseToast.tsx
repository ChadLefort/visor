import { RELEASE_CHECK } from '@visor/shared/build/new-release';
import { persistedStore } from '@visor/ui/state/persisted';
import { toast } from '@visor/ui/toasts/toast';
import { useEffect } from 'react';
import type { FC } from 'react';
import * as z from 'zod/mini';

import { useAuthenticated } from '~/web/auth/queries';
import { useDashboardPart } from '~/web/data/dashboard';
import { inInstanceFrame } from '~/web/instances/frame';

const announced = persistedStore({
  key: 'visor:updates:announced',
  defaults: { url: '' },
  schema: z.object({ url: z.optional(z.string()) }),
});

const Announcement: FC = () => {
  const release = useDashboardPart(({ newRelease }) => newRelease).data;

  useEffect(() => {
    if (!release || inInstanceFrame() || announced.getState().url === release.url) return;

    announced.setState({ url: release.url });
    toast.info(release.title, {
      detail: release.command && `Update with ${release.command}`,
      stays: true,
      action: {
        label: RELEASE_CHECK.link,
        onPress: () => window.open(release.url, '_blank', 'noopener,noreferrer'),
      },
    });
  }, [release]);

  return null;
};

export const ReleaseToast: FC = () => (useAuthenticated() ? <Announcement /> : null);

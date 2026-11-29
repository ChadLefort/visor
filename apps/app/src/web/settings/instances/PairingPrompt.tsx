import { lazy, Suspense } from 'react';
import type { FC } from 'react';

import { useAuthenticated } from '~/web/auth/queries';

import { useSharing } from './sharing-hooks';

const IncomingPairing = lazy(() =>
  import('./IncomingPairing').then((module) => ({ default: module.IncomingPairing })),
);

const Sharing: FC = () =>
  useSharing().data?.enabled ? (
    <Suspense>
      <IncomingPairing />
    </Suspense>
  ) : null;

export const PairingPrompt: FC = () => (useAuthenticated() ? <Sharing /> : null);

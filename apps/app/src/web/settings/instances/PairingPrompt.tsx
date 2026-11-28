import { type FC, lazy, Suspense } from 'react';

import { useAuthenticated } from '@/web/auth/queries';

import { useSharing } from './sharing-hooks';

// Only an instance that shares can be asked to link, so the rest never load what asks.
const IncomingPairing = lazy(() =>
  import('./IncomingPairing').then((module) => ({ default: module.IncomingPairing })),
);

const Sharing: FC = () =>
  useSharing().data?.enabled ? (
    <Suspense>
      <IncomingPairing />
    </Suspense>
  ) : null;

/**
 * Another Visor asking to link with this one, shown in any open tab, since a machine like a home
 * server has no screen of its own. Only while signed in and sharing, and only for a request taken
 * while Settings, Instances was open.
 */
export const PairingPrompt: FC = () => (useAuthenticated() ? <Sharing /> : null);

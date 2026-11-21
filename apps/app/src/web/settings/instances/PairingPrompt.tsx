import { type FC, lazy, Suspense, useState } from 'react';

import { useAuthenticated } from '@/web/auth/queries';

import { usePairing } from './pairing-hooks';
import { useSharing } from './sharing-hooks';

// Loaded only when another Visor asks, so every page's first load stays as it was.
const PairingDialog = lazy(() =>
  import('./PairingDialog').then((module) => ({ default: module.PairingDialog })),
);

const Prompt: FC = () => {
  const pairing = usePairing(true);
  const [closed, setClosed] = useState<string>();
  const incoming = pairing.data?.incoming;

  if (!incoming || incoming.id === closed) return null;

  return (
    <Suspense>
      <PairingDialog side={incoming} asked={false} onClose={() => setClosed(incoming.id)} />
    </Suspense>
  );
};

const Sharing: FC = () => (useSharing().data?.enabled ? <Prompt /> : null);

/**
 * Another Visor asking to link with this one, shown in any open tab, since a machine like a home
 * server has no screen of its own. Only while signed in and sharing.
 */
export const PairingPrompt: FC = () => (useAuthenticated() ? <Sharing /> : null);

import { type FC, lazy, Suspense, useState } from 'react';

import { useAuthenticated } from '@/web/auth/queries';

import { usePairing } from './pairing-hooks';
import { useSharing } from './sharing-hooks';

// Loaded only when another Visor asks, so every page's first load stays as it was.
const PairingDialog = lazy(() =>
  import('./PairingDialog').then((module) => ({ default: module.PairingDialog })),
);

const Prompt: FC = () => {
  const pairing = usePairing();
  const [closed, setClosed] = useState<string>();
  const asking = pairing.data?.incoming.filter((side) => side.id !== closed) ?? [];
  const [incoming] = asking;

  if (!incoming) return null;

  return (
    <Suspense>
      <PairingDialog
        side={incoming}
        asked={false}
        others={asking.length - 1}
        onClose={() => setClosed(incoming.id)}
      />
    </Suspense>
  );
};

const Sharing: FC = () => (useSharing().data?.enabled ? <Prompt /> : null);

/**
 * Another Visor asking to link with this one, shown in any open tab, since a machine like a home
 * server has no screen of its own. Only while signed in and sharing, and only for a request taken
 * while Settings, Instances was open.
 */
export const PairingPrompt: FC = () => (useAuthenticated() ? <Sharing /> : null);

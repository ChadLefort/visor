import { type FC, lazy, Suspense, useState } from 'react';

import { usePairing } from './pairing-hooks';

// Loaded only when another Visor asks, so it stays out of every page's first load.
const PairingDialog = lazy(() =>
  import('./PairingDialog').then((module) => ({ default: module.PairingDialog })),
);

/** Another Visor's request to link with this one, until the owner closes it. */
export const IncomingPairing: FC = () => {
  const pairing = usePairing();
  const [closed, setClosed] = useState<string>();
  const incoming = pairing.data?.incoming.find((side) => side.id !== closed);

  if (!incoming) return null;

  return (
    <Suspense>
      <PairingDialog side={incoming} asked={false} onClose={() => setClosed(incoming.id)} />
    </Suspense>
  );
};

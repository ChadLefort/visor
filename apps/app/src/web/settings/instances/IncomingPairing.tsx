import { type FC, lazy, Suspense, useState } from 'react';

import { usePairing } from './pairing-hooks';

// Loaded only when another Visor asks, so it stays out of every page's first load.
const PairingDialog = lazy(() =>
  import('./PairingDialog').then((module) => ({ default: module.PairingDialog })),
);

/** The first request another Visor made to link with this one, until the owner closes it. */
export const IncomingPairing: FC = () => {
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

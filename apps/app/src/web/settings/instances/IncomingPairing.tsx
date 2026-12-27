import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

import { usePairing } from './pairing-hooks';

const PairingDialog = lazy(() =>
  import('./PairingDialog').then((module) => ({ default: module.PairingDialog })),
);

export const IncomingPairing: FC = () => {
  const pairing = usePairing();
  const [closed, setClosed] = useState<string>();
  const incoming = pairing.data?.incoming.find((side) => side.id !== closed);

  if (!incoming) return null;

  return (
    <Suspense>
      <PairingDialog
        key={incoming.id}
        side={incoming}
        asked={false}
        onClose={() => setClosed(incoming.id)}
      />
    </Suspense>
  );
};

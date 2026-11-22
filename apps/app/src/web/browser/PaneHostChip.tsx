import { isMac } from '@visor/ui/keys/keymap';
import { type FC, useEffect, useState } from 'react';

import { useListedInstances } from '@/web/instances/useInstances';

const DRIVING_MS = 5000;

// The stamp is by the other instance's clock, so a new one is timed from when it arrives here.
const useDriving = (driven: number | undefined) => {
  const [first] = useState(driven);
  const [expired, setExpired] = useState<number>();

  useEffect(() => {
    if (driven === undefined || driven === first) return;

    const timer = setTimeout(() => setExpired(driven), DRIVING_MS);

    return () => clearTimeout(timer);
  }, [driven, first]);

  return driven !== undefined && driven !== first && driven !== expired;
};

type PaneHostChipProps = { driven?: number };

/** Says that a pane on this computer is another instance's, and when that instance's agent drives it. */
export const PaneHostChip: FC<PaneHostChipProps> = ({ driven }) => {
  const instance = useListedInstances().find((item) => item.current)?.name ?? location.host;
  const driving = useDriving(driven);
  const computer = isMac() ? 'this Mac' : 'this computer';

  return (
    <span className={`badge browser-host${driving ? ' badge-warning' : ''}`} role="status">
      {driving ? `${instance}'s agent is using this pane` : `On ${computer} for ${instance}`}
    </span>
  );
};

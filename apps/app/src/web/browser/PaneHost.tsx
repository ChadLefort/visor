import { Button, Tooltip, TooltipTrigger } from '@visor/ui/controls';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { Globe } from 'lucide-react';
import { type FC, useEffect, useState } from 'react';

import { windowInstance } from '@/web/shared/desktop-bridge';

import { thisComputer } from './this-computer';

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

type PaneHostProps = { driven?: number };

/**
 * Whose agent uses this pane on this computer, by that instance's mark, lit while its agent drives
 * it. The explanation opens on hover and focus like a tooltip, and on a press for touch.
 */
export const PaneHost: FC<PaneHostProps> = ({ driven }) => {
  const instance = windowInstance();
  const name = instance?.name ?? location.host;
  const driving = useDriving(driven);
  const [open, setOpen] = useState(false);

  return (
    <TooltipTrigger isOpen={open} onOpenChange={setOpen} shouldCloseOnPress={false}>
      <Button
        className="browser-pane-host"
        aria-label={`Browser pane used by ${name}`}
        data-driving={driving || undefined}
        onPress={() => setOpen(true)}
      >
        {instance ? <InstanceBadge {...instance} /> : <Globe size={16} aria-hidden="true" />}
      </Button>
      <Tooltip placement="top">
        {name}'s agent is using {thisComputer()}'s browser pane. <br />
        Sign-ins here stay on {thisComputer()}, in a profile only this chat uses.
      </Tooltip>
    </TooltipTrigger>
  );
};

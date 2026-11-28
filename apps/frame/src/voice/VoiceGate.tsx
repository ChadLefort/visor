import { useEffect, useState } from 'react';

import { useFrame } from '../data/store';
import { loadActive } from '../lazy';
import { useModule } from '../useModule';

/** How long the reply stays up after the satellite goes quiet. */
const LINGER_MS = 8000;

/**
 * Shows the mascot while a Home Assistant voice satellite listens, thinks or speaks, and the reply for
 * a few seconds after it goes quiet, timed from when the frame saw that: full screen over the
 * dashboard, docked over the photos while idle. A reply already quiet when the page loads stays
 * down. Closing it hides that exchange until the satellite starts another.
 */
export const VoiceGate = ({ full }: { full: boolean }) => {
  const voice = useFrame('voice');
  const [closedAt, setClosedAt] = useState<string>();
  const [seen, setSeen] = useState(voice?.phase);
  const [lingering, setLingering] = useState<string>();
  const at = voice?.at;
  const quiet = voice?.phase === 'idle';

  // The satellite went quiet while the frame watched: the reply stays up a while from now.
  if (voice?.phase !== seen) {
    setSeen(voice?.phase);

    if (quiet && seen !== undefined && seen !== 'idle' && voice.reply) setLingering(at);
  }

  useEffect(() => {
    if (lingering === undefined) return undefined;

    const timer = setTimeout(() => setLingering(undefined), LINGER_MS);

    return () => clearTimeout(timer);
  }, [lingering]);

  const shown = voice !== undefined && closedAt !== at && (!quiet || lingering === at);
  const overlay = useModule(loadActive, shown);

  if (!shown || !overlay) return null;

  return <overlay.VoiceOverlay voice={voice} full={full} onClose={() => setClosedAt(at)} />;
};

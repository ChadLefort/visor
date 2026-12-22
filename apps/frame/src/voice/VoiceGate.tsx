import { FRAME_GATES } from '@visor/frame-shared/wire/frame';
import { useEffect, useState } from 'react';

import { useFrame } from '../data/store';
import { loadActive } from '../lazy';
import { useModule } from '../useModule';

export const VoiceGate = ({ full }: { full: boolean }) => {
  const voice = useFrame('voice');
  const [closedAt, setClosedAt] = useState<string>();
  const [seen, setSeen] = useState(voice?.phase);
  const [lingering, setLingering] = useState<string>();
  const at = voice?.at;
  const quiet = voice?.phase === 'idle';

  if (voice?.phase !== seen) {
    setSeen(voice?.phase);

    if (quiet && seen !== undefined && seen !== 'idle' && voice.reply) setLingering(at);
  }

  useEffect(() => {
    if (lingering === undefined) return undefined;

    const timer = setTimeout(() => setLingering(undefined), FRAME_GATES.voiceLingerMs);

    return () => clearTimeout(timer);
  }, [lingering]);

  const shown = voice !== undefined && closedAt !== at && (!quiet || lingering === at);
  const overlay = useModule(loadActive, shown);

  if (!shown || !overlay) return null;

  return <overlay.VoiceOverlay voice={voice} full={full} onClose={() => setClosedAt(at)} />;
};

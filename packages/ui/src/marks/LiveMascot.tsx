import { VOICE_SWELL } from '@visor/brand/mascot-life';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useEffect, useRef } from 'react';
import type { FC } from 'react';

import { liveMascot } from './mascot-life';
import type { MascotState } from './mascot-life';
import { MascotMark } from './MascotMark';

type LiveMascotProps = {
  state?: MascotState;
  level?: number;
  size?: number;
  className?: string;
  label?: string;
};

export const LiveMascot: FC<LiveMascotProps> = ({ state = 'idle', level = 0, ...mark }) => {
  const own = useRef<SVGSVGElement>(null);
  const voiced = state === 'listening' || state === 'speaking';

  useEffect(() => {
    if (!own.current) return;

    return liveMascot(own.current, state);
  }, [state]);

  return (
    <MascotMark
      {...mark}
      ref={own}
      style={voiced ? cssVars({ '--voice-swell': 1 + level * VOICE_SWELL }) : undefined}
    />
  );
};

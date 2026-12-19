import { VOICE_SWELL } from '@visor/brand/mascot-life';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useEffect, useRef } from 'react';
import type { FC } from 'react';

import { liveMascot, SCAN_CSS } from './mascot-life';
import type { MascotState } from './mascot-life';
import { MascotMark } from './MascotMark';

type LiveMascotProps = {
  state?: MascotState;
  level?: number;
  size?: number;
  className?: string;
  label?: string;
};

export const LiveMascot: FC<LiveMascotProps> = ({
  state = 'idle',
  level = 0,
  className,
  ...mark
}) => {
  const own = useRef<SVGSVGElement>(null);
  const voiced = state === 'listening' || state === 'speaking';

  useEffect(() => {
    if (!own.current) return;

    return liveMascot(own.current, state);
  }, [state]);

  const scanning = state === 'thinking';

  return (
    <>
      {scanning && <style>{SCAN_CSS}</style>}
      <MascotMark
        {...mark}
        ref={own}
        className={
          [className, scanning && 'mascot-scanning'].filter(Boolean).join(' ') || undefined
        }
        style={voiced ? cssVars({ '--voice-swell': 1 + level * VOICE_SWELL }) : undefined}
      />
    </>
  );
};

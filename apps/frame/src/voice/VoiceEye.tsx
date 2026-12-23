import type { FrameVoice } from '@visor/frame-shared/wire/frame';
import { useEffect, useRef } from 'react';

import { useFrame } from '../data/store';
import { voiceEye } from './voice-eye';

const LOOKS = {
  full: { size: 320, dot: 4, glowDot: 5, reach: 2.4 },
  docked: { size: 128, dot: 2, glowDot: 3, reach: 1.6 },
} as const;

export const VoiceEye = ({
  phase,
  full,
  night,
}: {
  phase: FrameVoice['phase'];
  full: boolean;
  night: boolean;
}) => {
  const eye = useRef<HTMLCanvasElement>(null);
  const glow = useRef<HTMLCanvasElement>(null);
  const drawn = useRef<ReturnType<typeof voiceEye>>(undefined);
  const theme = useFrame('theme');
  const { size, dot, glowDot, reach } = LOOKS[full ? 'full' : 'docked'];
  const radius = size / 2 / glowDot;
  const across = Math.ceil(radius * reach * 2);
  const inset = (size - across * glowDot) / 2;

  useEffect(() => {
    if (!eye.current || !glow.current) return;

    const next = voiceEye({ eye: eye.current, glow: glow.current, night, radius, reach });

    drawn.current = next;

    return next.stop;
  }, [night, radius, reach, theme]);

  useEffect(() => {
    drawn.current?.turn(phase);
  }, [phase, night, radius, reach, theme]);

  return (
    <div className="voice-eye" style={{ width: size, height: size }} aria-hidden="true">
      <canvas
        ref={glow}
        width={across}
        height={across}
        style={{ top: inset, left: inset, width: across * glowDot, height: across * glowDot }}
      />
      <canvas
        ref={eye}
        width={size / dot}
        height={size / dot}
        style={{ top: 0, left: 0, width: size, height: size }}
      />
    </div>
  );
};

import { MascotMark } from '@visor/ui/marks/MascotMark';
import { useRef } from 'react';
import type { ReactNode } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useReducedMotion, useTypingClock } from '../motion/useClock';
import { useWatchPointer } from '../motion/useWatchPointer';

export const MascotHero = ({
  wordmark,
  tagline,
  children,
}: {
  wordmark: string;
  tagline: string;
  children: ReactNode;
}) => {
  const ref = useRef<HTMLElement>(null);
  const active = useActive(ref);
  const still = useReducedMotion();
  const elapsed = useTypingClock(active, 0.4);
  const mark = useRef<SVGSVGElement>(null);
  const look = useWatchPointer(mark, active && !still);

  return (
    <header ref={ref} className="hero band-grid">
      <MascotMark ref={mark} className="mascot" size={256} look={look ?? { x: 0, y: 0 }} />
      <h1 className="wordmark">{wordmark}</h1>
      <p className="hero-tagline">
        <TypedLine text={tagline} elapsed={elapsed} />
      </p>
      {children}
    </header>
  );
};

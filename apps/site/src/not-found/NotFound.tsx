import { SentinelMark } from '@visor/ui/SentinelMark';
import { useRef } from 'react';
import { Link } from 'react-aria-components';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock, useReducedMotion } from '../motion/useClock';
import { useWatchPointer } from '../motion/useWatchPointer';

/** An address with no page: the Sentinel watching the pointer, as on the home page, and two ways on. */
export const NotFound = () => {
  const ref = useRef<HTMLElement>(null);
  const active = useActive(ref);
  // With reduced motion the eye holds still, as every scene does.
  const still = useReducedMotion();
  const time = useClock(active, 600, 600);
  const mark = useRef<SVGSVGElement>(null);
  const look = useWatchPointer(mark, active && !still);

  return (
    <section ref={ref} className="hero band-grid">
      <SentinelMark ref={mark} className="sentinel" size={256} look={look ?? { x: 0, y: 0 }} />
      <h1 className="wordmark">404</h1>
      <p className="hero-tagline">
        <TypedLine text="page not found" elapsed={time - 0.4} />
      </p>
      <div className="actions">
        <Link className="button button-primary" href="/">
          Back to Visor
        </Link>
        <Link className="button" href="/docs/">
          Read the docs
        </Link>
      </div>
    </section>
  );
};

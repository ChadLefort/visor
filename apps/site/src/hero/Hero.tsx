import { TAGLINE } from '@visor/brand/wordmark';
import { GithubIcon } from '@visor/ui/BrandIcons';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { useRef } from 'react';
import { Link } from 'react-aria-components';

import { DownloadButton } from '../download/DownloadButton';
import type { Downloads } from '../download/release';
import { GITHUB, TOUR } from '../links';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock, useReducedMotion } from '../motion/useClock';
import { useWatchPointer } from './useWatchPointer';

/** The first screen: the Sentinel watching the pointer, the name, the tagline typing out. */
export const Hero = ({ downloads }: { downloads: Downloads }) => {
  const ref = useRef<HTMLElement>(null);
  const active = useActive(ref);
  // With reduced motion the eye holds still, as every scene does.
  const still = useReducedMotion();
  const time = useClock(active, 600, 600);
  const mark = useRef<SVGSVGElement>(null);
  const look = useWatchPointer(mark, active && !still);

  return (
    <header ref={ref} className="hero band-grid">
      <SentinelMark ref={mark} className="sentinel" size={256} look={look ?? { x: 0, y: 0 }} />
      <h1 className="wordmark">VISOR</h1>
      <p className="hero-tagline">
        <TypedLine text={TAGLINE} elapsed={time - 0.4} />
      </p>
      <p className="hero-lede">
        It walks Jira tickets and Kanban tasks from research to a green pull request, with one agent
        conversation per item. Everything runs on your machine.
      </p>
      <div className="actions">
        <DownloadButton downloads={downloads} />
        <Link className="button" href={GITHUB}>
          <GithubIcon size={16} />
          View on GitHub
        </Link>
        <Link className="button button-quiet" href={TOUR}>
          Watch the tour
        </Link>
      </div>
    </header>
  );
};

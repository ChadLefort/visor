import '../dither/dither.css';
import './hero.css';

import { WORDMARK } from '@visor/brand/wordmark';
import { docsUrl, GITHUB } from '@visor/shared/site';
import { useRef } from 'react';
import { Link } from 'react-aria-components';

import { DitherEye } from '../dither/DitherEye';
import { Glow } from '../dither/Glow';
import { DownloadButton } from '../download/DownloadButton';
import type { Downloads } from '../download/release';
import { useInstall } from '../download/useInstall';
import { useNewestDownloads } from '../download/useNewestDownloads';
import { TOUR } from '../links';
import { useStill } from '../motion/useStill';
import { Install } from './Install';

export const Hero = ({ deployed }: { deployed: Downloads }) => {
  const eye = useRef<HTMLDivElement>(null);
  const downloads = useNewestDownloads(deployed);
  const install = useInstall(downloads);
  const still = useStill();

  return (
    <header className="opening">
      <Glow from={eye} />
      <div ref={eye} className="opening-eye">
        <DitherEye cells={176} />
      </div>
      <div className="opening-copy">
        <h1 className="wordmark">{WORDMARK.text}</h1>
        <p className="opening-line">
          work with your agents{' '}
          <span className="splits" data-still={still}>
            <span>side</span> <span>by</span> <span>side</span>
          </span>
        </p>
        <p>
          it takes tasks from research to <span className="marker">green pull requests</span>,
          <br />
          on the model accounts you already have.
        </p>
        <Install downloads={downloads} install={install} />
        <div className="opening-links">
          {install.way !== 'agent' && <DownloadButton downloads={downloads} file={install.file} />}
          <Link href={TOUR}>watch the tour ↗</Link>
          <Link href={docsUrl('')}>docs ↗</Link>
          <Link href={GITHUB}>github ↗</Link>
        </div>
      </div>
    </header>
  );
};

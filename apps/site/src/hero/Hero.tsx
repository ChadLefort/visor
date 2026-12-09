import { TAGLINE, WORDMARK } from '@visor/brand/wordmark';
import { GITHUB } from '@visor/shared/site';
import { GithubIcon } from '@visor/ui/marks/BrandIcons';
import { Link } from 'react-aria-components';

import { DownloadButton } from '../download/DownloadButton';
import type { Downloads } from '../download/release';
import { TOUR } from '../links';
import { MascotHero } from './MascotHero';

export const Hero = ({ downloads }: { downloads: Downloads }) => (
  <MascotHero wordmark={WORDMARK.text} tagline={TAGLINE}>
    <p className="hero-lede">
      Tasks from research to green pull requests, with one agent conversation per task.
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
  </MascotHero>
);

import '../dither/dither.css';
import '../hero/hero.css';

import { docsUrl } from '@visor/shared/site';
import { useRef } from 'react';
import { Link } from 'react-aria-components';

import { DitherEye } from '../dither/DitherEye';
import { Glow } from '../dither/Glow';

export const NotFound = () => {
  const eye = useRef<HTMLDivElement>(null);

  return (
    <header className="opening">
      <Glow from={eye} />
      <div ref={eye} className="opening-eye">
        <DitherEye cells={176} scanned />
      </div>
      <div className="opening-copy">
        <h1 className="wordmark">404</h1>
        <p className="opening-line">page not found</p>
        <div className="opening-links">
          <Link href="/">back to visor ↗</Link>
          <Link href={docsUrl('')}>docs ↗</Link>
        </div>
      </div>
    </header>
  );
};

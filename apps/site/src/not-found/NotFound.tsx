import { Link } from 'react-aria-components';

import { MascotHero } from '../hero/MascotHero';

export const NotFound = () => (
  <MascotHero wordmark="404" tagline="page not found">
    <div className="actions">
      <Link className="button button-primary" href="/">
        Back to Visor
      </Link>
      <Link className="button" href="/docs/">
        Read the docs
      </Link>
    </div>
  </MascotHero>
);

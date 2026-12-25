import { Link } from '@tanstack/react-router';
import type { FC, PropsWithChildren } from 'react';

import '../assets/providers-link.css';

export const ProvidersLink: FC<PropsWithChildren> = ({ children }) => (
  <Link className="providers-link" to="/settings/$section" params={{ section: 'providers' }}>
    {children}
  </Link>
);

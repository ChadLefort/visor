import { Link } from '@tanstack/react-router';
import type { FC } from 'react';

/** Where Beszel is set up, for a card with nothing to show until it is. */
export const ConnectBeszel: FC = () => (
  <>
    Connect Beszel under <Link to="/bot/connectors">Bot, Connectors</Link>.
  </>
);

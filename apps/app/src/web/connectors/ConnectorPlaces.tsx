import { Link, linkOptions } from '@tanstack/react-router';
import { CONNECTOR_PLACES, CONNECTOR_WORDS } from '@visor/shared/integrations/connector-words';
import type { ConnectorId } from '@visor/shared/integrations/connector-words';
import { ChevronRight } from 'lucide-react';
import type { FC } from 'react';

const PLACES = {
  chats: linkOptions({ to: '/chat' }),
  crons: linkOptions({ to: '/bot/crons' }),
  heartbeat: linkOptions({ to: '/bot/heartbeat' }),
  calendar: linkOptions({ to: '/calendar' }),
  home: linkOptions({ to: '/' }),
  servers: linkOptions({ to: '/servers' }),
  frame: linkOptions({ to: '/settings/$section', params: { section: 'frame' } }),
} satisfies Record<keyof typeof CONNECTOR_PLACES, unknown>;

export const ConnectorPlaces: FC<{ connector: ConnectorId }> = ({ connector }) => (
  <div className="connector-fact">
    <dt>Used in</dt>
    <dd className="connector-places">
      {CONNECTOR_WORDS[connector].uses.map((place) => (
        <Link key={place} {...PLACES[place]} className="filter-chip connector-place">
          {CONNECTOR_PLACES[place]}
          <ChevronRight size={14} aria-hidden="true" />
        </Link>
      ))}
    </dd>
  </div>
);

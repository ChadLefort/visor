import { useQuery } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { HomeCard, HomeCardKind } from '@visor/shared/home/home-cards';

import type { LinkedConnector } from '~/web/connectors/ConnectorSettingsLink';
import { serversOptions } from '~/web/servers/queries';

import { nextSystem } from './home-edit';
import type { NewCard } from './home-edit';

const SOURCE: Partial<Record<HomeCardKind, LinkedConnector>> = {
  weather: 'home-assistant',
  server: 'beszel',
  containers: 'beszel',
};

export const useCardSources = (dashboard: Dashboard | undefined, cards: readonly HomeCard[]) => {
  const servers = useQuery(serversOptions('1h')).data;
  const systems = servers?.systems.map(({ id, name }) => ({ id, name })) ?? [];

  const connected = {
    'home-assistant': !dashboard || dashboard.homeAssistant?.connected === true,
    beszel: !servers || servers.connected,
  };

  return {
    systems,
    missing: (kind: HomeCardKind) => {
      const source = SOURCE[kind];

      return source && !connected[source] ? source : undefined;
    },
    newCard: (kind: HomeCardKind): NewCard => ({
      kind,
      ...(kind === 'server' ? { system: nextSystem(cards, systems) } : {}),
    }),
  };
};

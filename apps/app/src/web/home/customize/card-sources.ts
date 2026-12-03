import { useQuery } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { HomeCard, HomeCardKind } from '@visor/shared/home/home-cards';

import { serversOptions } from '~/web/servers/queries';

import { nextSystem } from './home-edit';
import type { NewCard } from './home-edit';

export type MissingSource = 'Home Assistant' | 'Beszel';

const SOURCE: Partial<Record<HomeCardKind, 'homeAssistant' | 'beszel'>> = {
  weather: 'homeAssistant',
  server: 'beszel',
  containers: 'beszel',
};

export const useCardSources = (dashboard: Dashboard | undefined, cards: readonly HomeCard[]) => {
  const servers = useQuery(serversOptions('1h')).data;
  const systems = servers?.systems.map(({ id, name }) => ({ id, name })) ?? [];

  const connected = {
    homeAssistant: !dashboard || dashboard.homeAssistant?.connected === true,
    beszel: !servers || servers.connected,
  };

  return {
    systems,
    missing: (kind: HomeCardKind): MissingSource | undefined => {
      const source = SOURCE[kind];

      if (!source || connected[source]) return undefined;

      return source === 'beszel' ? 'Beszel' : 'Home Assistant';
    },
    newCard: (kind: HomeCardKind): NewCard => ({
      kind,
      ...(kind === 'server' ? { system: nextSystem(cards, systems) } : {}),
    }),
  };
};

import { useQuery } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import type { HomeCard, HomeCardKind } from '@visor/shared/home-cards';

import { serversOptions } from '~/web/servers/queries';

import { type NewCard, nextSystem } from './home-edit';

/** What a kind's card reads that isn't set up yet, which the library says rather than add it. */
export type MissingSource = 'Home Assistant' | 'Beszel';

const SOURCE: Partial<Record<HomeCardKind, 'homeAssistant' | 'beszel'>> = {
  weather: 'homeAssistant',
  server: 'beszel',
  containers: 'beszel',
};

/**
 * Where the cards' data comes from: whether Home Assistant and Beszel are set up, and Beszel's
 * systems for a server card. Until they answer, every kind counts as set up.
 */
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

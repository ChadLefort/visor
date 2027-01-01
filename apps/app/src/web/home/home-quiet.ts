import type { Cron } from '@visor/shared/crons/crons';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { HomeCard, HomeCardKind } from '@visor/shared/home/home-cards';

import { useNow } from '~/web/shared/useNow';
import { useWorking } from '~/web/tickets/attention';

import { useHomeShape, useRememberQuiet } from './home-shape';
import type { HomeSources } from './home-sources';

export const nextCrons = (crons: readonly Cron[] | undefined, now: number) =>
  (crons ?? [])
    .filter((cron) => cron.enabled && cron.nextRunAt && Date.parse(cron.nextRunAt) > now)
    .toSorted((a, b) => (a.nextRunAt ?? '').localeCompare(b.nextRunAt ?? ''));

const emptyOnce = (loading: boolean, count: number) => (count ? false : loading ? undefined : true);

export const useQuietCards = (
  cards: readonly HomeCard[],
  dashboard: Dashboard | undefined,
  { needs, today }: HomeSources,
): ReadonlySet<string> => {
  const now = useNow();
  const working = useWorking(dashboard);
  const remembered = useHomeShape().quiet;
  const loading = !dashboard;

  const empty: Partial<Record<HomeCardKind, boolean>> = {
    needs: emptyOnce(loading || needs.loading, needs.all.length),
    today: emptyOnce(loading || today.loading, today.events.length + today.crons.length),
    todos: emptyOnce(loading, dashboard?.todos?.filter((todo) => !todo.completedAt).length ?? 0),
    working: emptyOnce(loading, working.length + nextCrons(dashboard?.crons, now).length),
  };

  const quiet = cards
    .filter(({ id, kind }) => empty[kind] ?? remembered.includes(id))
    .map(({ id }) => id);

  useRememberQuiet(quiet);

  return new Set(quiet);
};

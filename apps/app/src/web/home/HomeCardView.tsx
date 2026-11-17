import type { Dashboard } from '@visor/shared/dashboard';
import type { CardSize } from '@visor/shared/frame-cards';
import type { HomeCard, HomeCardKind } from '@visor/shared/home-cards';
import { placeHomeCards } from '@visor/shared/home-grid';
import { type FC, lazy, Suspense } from 'react';

import { ClockCard } from './ClockCard';
import { HOME_CARD_INFO } from './home-card-kinds';
import { type HomeCardSize, HomeCardSizeContext, sizeOf } from './home-card-size';
import type { HomeSources } from './home-sources';
import { SkeletonCard } from './HomeSkeleton';
import { NeedsYouCard } from './NeedsYouCard';
import { TodayCard } from './TodayCard';
import { TodosCard } from './TodosCard';
import { weatherCondition } from './weather';
import { NoWeather, WeatherCard } from './WeatherCard';
import { WorkingCard } from './WorkingCard';

// The cards Home doesn't start with load with the first one of their kind.
const ServerCard = lazy(() =>
  import('./ServerCard').then((module) => ({ default: module.ServerCard })),
);

const ContainersCard = lazy(() =>
  import('./ContainersCard').then((module) => ({ default: module.ContainersCard })),
);

const ForecastCard = lazy(() =>
  import('./ForecastCard').then((module) => ({ default: module.ForecastCard })),
);

type CardProps = { card: HomeCard; dashboard: Dashboard; sources: HomeSources };

const Needs: FC<CardProps> = ({ dashboard, sources: { needs } }) => (
  <NeedsYouCard
    needs={needs.all}
    dashboard={dashboard}
    onDismiss={needs.dismiss}
    loading={needs.loading}
  />
);

const Today: FC<CardProps> = ({ sources: { today } }) => (
  <TodayCard events={today.events} crons={today.crons} loading={today.loading} />
);

const Todos: FC<CardProps> = ({ dashboard }) => <TodosCard todos={dashboard.todos} />;

const Working: FC<CardProps> = ({ dashboard }) => <WorkingCard dashboard={dashboard} />;

const Weather: FC<CardProps> = ({ card, dashboard }) => {
  const connected = dashboard.homeAssistant?.connected === true;
  const shows = card.shows ?? 'now';

  return shows === 'now' ? (
    <WeatherCard connected={connected} />
  ) : (
    <ForecastCard
      shows={shows}
      connected={connected}
      info={HOME_CARD_INFO.weather}
      sky={weatherCondition}
      empty={<NoWeather connected={connected} />}
    />
  );
};

const Server: FC<CardProps> = ({ card }) => (
  <ServerCard system={card.system} info={HOME_CARD_INFO.server} />
);

const Containers: FC = () => <ContainersCard info={HOME_CARD_INFO.containers} />;

const CARDS: Record<HomeCardKind, FC<CardProps>> = {
  needs: Needs,
  today: Today,
  todos: Todos,
  working: Working,
  weather: Weather,
  clock: ClockCard,
  server: Server,
  containers: Containers,
};

type HomeCardViewProps = CardProps & {
  /**
   * Its size in cells, with the cells' size in px when they aren't those of Home at its widest;
   * unset, its own box or the size Home packs it at.
   */
  size?: CardSize | HomeCardSize;
  /** Drawn to look at only: nothing in it can be pressed or focused. */
  inert?: boolean;
};

// A card on its own takes its box, or the size it's packed at.
const ownSize = (card: HomeCard): CardSize => {
  const { w, h } = placeHomeCards([card])[0] ?? { w: 4, h: 6 };

  return { w, h };
};

/**
 * One of Home's cards as Home draws it, showing what its size has room for. The server and
 * containers cards read Beszel through `serversOptions('1h')`, and the forecast cards
 * `['home-forecast']`, so a preview can seed them in the query cache.
 */
export const HomeCardView: FC<HomeCardViewProps> = ({ card, size, inert, ...props }) => {
  const Card = CARDS[card.kind];

  return (
    <HomeCardSizeContext value={{ ...sizeOf(size ?? ownSize(card)), inert }}>
      <Suspense fallback={<SkeletonCard card={card} />}>
        <Card card={card} {...props} />
      </Suspense>
    </HomeCardSizeContext>
  );
};

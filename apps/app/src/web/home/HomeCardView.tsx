import type { Dashboard } from '@visor/shared/dashboard';
import { type HomeCard, type HomeCardKind, homeCardWidth } from '@visor/shared/home-cards';
import type { FC } from 'react';

import { ClockCard } from './ClockCard';
import { HomeCardWidth } from './home-card-width';
import type { HomeSources } from './home-sources';
import { NeedsYouCard } from './NeedsYouCard';
import { TodayCard } from './TodayCard';
import { TodosCard } from './TodosCard';
import { WeatherCard } from './WeatherCard';
import { WorkingCard } from './WorkingCard';

type CardProps = { dashboard: Dashboard; sources: HomeSources };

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

const Weather: FC<CardProps> = ({ dashboard }) => (
  <WeatherCard connected={dashboard.homeAssistant?.connected === true} />
);

const CARDS: Record<HomeCardKind, FC<CardProps>> = {
  needs: Needs,
  today: Today,
  todos: Todos,
  working: Working,
  weather: Weather,
  clock: ClockCard,
};

type HomeCardViewProps = CardProps & { card: HomeCard };

/** One of Home's cards as Home draws it, across as many columns as it was given. */
export const HomeCardView: FC<HomeCardViewProps> = ({ card, ...props }) => {
  const Card = CARDS[card.kind];

  return (
    <HomeCardWidth value={homeCardWidth(card)}>
      <Card {...props} />
    </HomeCardWidth>
  );
};

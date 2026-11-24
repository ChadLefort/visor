import type { HomeCard as Card, HomeCardKind } from '@visor/shared/home-cards';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { QuickCaptureBone } from '@/web/todos/QuickCapture';

import { ClockCard } from './ClockCard';
import { CardBones, ReadingBones, Round, ServerBones } from './home-bones';
import { HOME_CARD_INFO } from './home-card-kinds';
import { HomeCardSizeContext, roomIn, todosRoom, useHomeCardSize } from './home-card-size';
import { MOST_LINES, useHomeShape } from './home-shape';
import { HomeCard } from './HomeCard';
import { HomeGrid } from './HomeGrid';

export const WeatherBone: FC = () => (
  <p className="home-weather" aria-hidden="true" data-skeleton="">
    <Bone width={18} height={18} className="bone-round" />
    <Bone width="9em" />
  </p>
);

type BonesProps = { alone?: boolean; rows?: number };

/** Needs you's rows before what it lists has come in: a mark, then a line. */
export const NeedsYouBones: FC<BonesProps> = ({ alone, rows }) => (
  <CardBones card={0} kind="detail" alone={alone} rows={rows} lead={<Round />} />
);

/** Today's rows before its events have come in: a time, then a line. */
export const TodayBones: FC<BonesProps> = ({ alone, rows }) => (
  <CardBones
    card={1}
    kind="line"
    alone={alone}
    rows={rows}
    lead={
      <span className="home-row-time">
        <Bone width="4em" />
      </span>
    }
  />
);

const TodosBones: FC = () => {
  const { capture, rows } = todosRoom(roomIn(useHomeCardSize()));

  return (
    <>
      <CardBones
        card={2}
        kind="todo"
        rows={rows}
        lead={
          <span className="home-todo-lead">
            <Bone width={22} height={22} className="bone-icon" />
          </span>
        }
      />
      {capture && <QuickCaptureBone inset />}
    </>
  );
};

const WorkingBones: FC = () => <CardBones card={3} kind="detail" lead={<Round />} />;

const BONES: Record<Exclude<HomeCardKind, 'clock'>, FC> = {
  needs: NeedsYouBones,
  today: TodayBones,
  todos: TodosBones,
  working: WorkingBones,
  weather: ReadingBones,
  server: ServerBones,
  containers: ServerBones,
};

type SkeletonCardProps = { card: Card };

/**
 * A card's header with bones where what it lists goes, as tall as it last was where the cards stack.
 * The clock needs nothing, so it shows.
 */
export const SkeletonCard: FC<SkeletonCardProps> = ({ card }) => {
  if (card.kind === 'clock') return <ClockCard />;

  const { title, icon } = HOME_CARD_INFO[card.kind];
  const Bones = BONES[card.kind];

  return (
    <HomeCard title={title} icon={icon} reading={card.kind === 'weather'} busy>
      <Bones />
    </HomeCard>
  );
};

type HomeSkeletonProps = { cards: readonly Card[]; hidden: readonly Card[] };

// A summary line's bones, each shorter than the one before, as balanced words wrap.
const SUMMARY_BONES = ['15em', '11em', '9em'] as const satisfies { length: typeof MOST_LINES };

/** The day's summary before what it sums up has come in, on as many lines as it last took. */
export const SummaryBones: FC = () => {
  const { summary } = useHomeShape();

  if (!summary) return null;

  return (
    <p className="home-summary" aria-hidden="true" data-skeleton="">
      {SUMMARY_BONES.slice(0, summary).map((width) => (
        <Bone key={width} width={width} />
      ))}
    </p>
  );
};

/**
 * Home before the dashboard lands: the weather and summary lines as they last showed, and the owner's
 * cards in their places, with bones where their text goes, so the real ones take the same places.
 */
export const HomeSkeleton: FC<HomeSkeletonProps> = ({ cards, hidden }) => {
  const { weather } = useHomeShape();

  return (
    <>
      {weather && <WeatherBone />}
      <SummaryBones />
      <HomeGrid cards={cards} hiddenCards={hidden} {...skeleton('Loading Home')}>
        {(card, size) => (
          <HomeCardSizeContext key={card.id} value={size}>
            <SkeletonCard card={card} />
          </HomeCardSizeContext>
        )}
      </HomeGrid>
    </>
  );
};

import type { HomeCard as Card, HomeCardKind } from '@visor/shared/home-cards';
import { Bone, skeleton } from '@visor/ui/Skeleton';
import type { FC } from 'react';

import { QuickCaptureBone } from '@/web/todos/QuickCapture';

import { ClockCard } from './ClockCard';
import { CardBones, ReadingBones, Round, ServerBones } from './home-bones';
import { HOME_CARD_INFO } from './home-card-kinds';
import {
  HomeCardSizeContext,
  roomIn,
  rowsThatFit,
  todosRoom,
  useHomeCardSize,
} from './home-card-size';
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
export const NeedsYouBones: FC<BonesProps> = ({ alone, rows }) => {
  const fit = rowsThatFit(useHomeCardSize(), 'detail');

  return <CardBones card={0} alone={alone} rows={rows ?? fit} lead={<Round />} />;
};

/** Today's rows before its events have come in: a time, then a line. */
export const TodayBones: FC<BonesProps> = ({ alone, rows }) => {
  const fit = rowsThatFit(useHomeCardSize(), 'line');

  return (
    <CardBones
      card={1}
      alone={alone}
      rows={rows ?? fit}
      lead={
        <span className="home-row-time">
          <Bone width="4em" />
        </span>
      }
    />
  );
};

const TodosBones: FC = () => {
  const { capture, rows } = todosRoom(roomIn(useHomeCardSize()));

  return (
    <>
      <CardBones
        card={2}
        rows={rows}
        lead={<Bone width={22} height={22} className="bone-icon" />}
      />
      {capture && <QuickCaptureBone inset />}
    </>
  );
};

const WorkingBones: FC = () => (
  <CardBones card={3} rows={rowsThatFit(useHomeCardSize(), 'detail')} lead={<Round />} />
);

const BONES: Record<Exclude<HomeCardKind, 'clock'>, FC> = {
  needs: NeedsYouBones,
  today: TodayBones,
  todos: TodosBones,
  working: WorkingBones,
  weather: ReadingBones,
  server: ServerBones,
  containers: ServerBones,
};

type SkeletonCardProps = {
  card: Card;
  /** Customize Home's preview passes none; the card's rows set its height. */
  height?: undefined;
};

/** A card's header with bones where what it lists goes. The clock needs nothing, so it shows. */
export const SkeletonCard: FC<SkeletonCardProps> = ({ card }) => {
  if (card.kind === 'clock') return <ClockCard />;

  const { title, icon } = HOME_CARD_INFO[card.kind];
  const Bones = BONES[card.kind];

  return (
    <HomeCard title={title} icon={icon} reading={card.kind === 'weather'}>
      <Bones />
    </HomeCard>
  );
};

type HomeSkeletonProps = { cards: readonly Card[]; hidden: readonly Card[] };

/**
 * Home before the dashboard lands: the weather and summary lines and the owner's cards in their
 * places, with bones where their text goes, so the real ones take the same places.
 */
export const HomeSkeleton: FC<HomeSkeletonProps> = ({ cards, hidden }) => (
  <>
    <WeatherBone />
    {/* Two lines on a phone, where what needs the owner and their next meeting wrap. */}
    <p className="home-summary" aria-hidden="true" data-skeleton="">
      <Bone width="15em" />
      <Bone width="11em" />
    </p>
    <HomeGrid cards={cards} hiddenCards={hidden} {...skeleton('Loading Home')}>
      {(card, size) => (
        <HomeCardSizeContext key={card.id} value={size}>
          <SkeletonCard card={card} />
        </HomeCardSizeContext>
      )}
    </HomeGrid>
  </>
);

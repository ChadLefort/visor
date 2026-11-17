import { type HomeCard as Card, type HomeCardKind, homeCardWidth } from '@visor/shared/home-cards';
import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import type { FC, ReactNode } from 'react';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';
import { QuickCaptureBone } from '@/web/todos/QuickCapture';

import { ClockCard } from './ClockCard';
import { HOME_CARD_INFO } from './home-card-kinds';
import { HomeCardWidth } from './home-card-width';
import { HOME_ROWS } from './home-rows';
import { HomeCard } from './HomeCard';

// A card that's loaded holds a few bones while one source catches up.
const ALONE_ROWS = 3;

export const WeatherBone: FC = () => (
  <p className="home-weather" aria-hidden="true" data-skeleton="">
    <Bone width={18} height={18} className="bone-round" />
    <Bone width="9em" />
  </p>
);

type CardBonesProps = {
  card: number;
  lead: ReactNode;
  /** On its own in a card that's loaded, so it waits a beat before showing, as a skeleton does. */
  alone?: boolean;
};

// Home's skeleton fills each card with as many rows as it lists, so on a phone, where the cards
// stack, the next card starts about where it will once they're filled. Side by side, home.css gives
// every card the same height, loading or not.
const CardBones: FC<CardBonesProps> = ({ card, lead, alone }) => (
  <ul className="home-rows" aria-hidden="true" data-skeleton={alone ? '' : undefined}>
    {range(alone ? ALONE_ROWS : HOME_ROWS).map((row) => (
      <li key={row} className="home-row-bone" style={wave(card + row)}>
        {lead}
        <span className="home-row-text">
          <Bone width={lineWidth(card * HOME_ROWS + row)} />
        </span>
      </li>
    ))}
  </ul>
);

type BonesProps = { alone?: boolean };

/** Needs you's rows before what it lists has come in: a mark, then a line. */
export const NeedsYouBones: FC<BonesProps> = ({ alone }) => (
  <CardBones card={0} alone={alone} lead={<Bone width={16} height={16} className="bone-round" />} />
);

/** Today's rows before its events have come in: a time, then a line. */
export const TodayBones: FC<BonesProps> = ({ alone }) => (
  <CardBones
    card={1}
    alone={alone}
    lead={
      <span className="home-row-time">
        <Bone width="4em" />
      </span>
    }
  />
);

const TodosBones: FC = () => (
  <>
    <CardBones card={2} lead={<Bone width={22} height={22} className="bone-icon" />} />
    <QuickCaptureBone inset />
  </>
);

/** A big reading's place while it loads: its mark, the number and a line. */
export const ReadingBones: FC = () => (
  <div className="home-reading" aria-hidden="true">
    <Bone width={40} height={40} className="bone-round" />
    <Bone width="3em" height={36} />
    <Bone width="8em" />
  </div>
);

const WorkingBones: FC = () => (
  <CardBones card={3} lead={<Bone width={16} height={16} className="bone-round" />} />
);

const BONES: Record<Exclude<HomeCardKind, 'clock'>, FC> = {
  needs: NeedsYouBones,
  today: TodayBones,
  todos: TodosBones,
  working: WorkingBones,
  weather: ReadingBones,
};

type SkeletonCardProps = { card: Card; height: { blockSize: number } | undefined };

/** A card's header with bones where what it lists goes. The clock needs nothing, so it shows. */
export const SkeletonCard: FC<SkeletonCardProps> = ({ card, height }) => {
  if (card.kind === 'clock') return <ClockCard />;

  const { title, icon } = HOME_CARD_INFO[card.kind];
  const Bones = BONES[card.kind];

  return (
    <HomeCard title={title} icon={icon} height={height}>
      <Bones />
    </HomeCard>
  );
};

/**
 * Home before the dashboard lands: the weather and summary lines and the owner's cards, with bones
 * where their text goes, so the real ones take the same places. Where the cards stack on a phone,
 * each is as tall as it was last time.
 */
export const HomeSkeleton: FC<{ cards: readonly Card[] }> = ({ cards }) => {
  const heights = useRememberedHeights('home:cards');

  return (
    <>
      <WeatherBone />
      {/* Two lines on a phone, where what needs the owner and their next meeting wrap. */}
      <p className="home-summary" aria-hidden="true" data-skeleton="">
        <Bone width="15em" />
        <Bone width="11em" />
      </p>
      <div className="home-cards" {...skeleton('Loading Home')}>
        {cards.map((card, index) => (
          <HomeCardWidth key={card.id} value={homeCardWidth(card)}>
            <SkeletonCard card={card} height={heightOf(heights, index)} />
          </HomeCardWidth>
        ))}
      </div>
    </>
  );
};

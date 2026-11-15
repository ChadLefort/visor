import { Bone, lineWidth, range, skeleton, wave } from '@visor/ui/Skeleton';
import { ShieldCheck } from 'lucide-react';
import type { FC, ReactNode } from 'react';

import { heightOf, useRememberedHeights } from '@/web/shared/remembered-heights';
import { QuickCaptureBone } from '@/web/todos/QuickCapture';
import { VIEW_ICONS } from '@/web/views/view-icons';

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

/**
 * Home before the dashboard lands: the weather and summary lines and the three cards, with bones
 * where their text goes, so the real ones take the same places. Where the cards stack on a phone,
 * each is as tall as it was last time.
 */
export const HomeSkeleton: FC = () => {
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
        <HomeCard title="Needs you" icon={ShieldCheck} height={heightOf(heights, 0)}>
          <NeedsYouBones />
        </HomeCard>
        <HomeCard title="Today" icon={VIEW_ICONS.calendar} height={heightOf(heights, 1)}>
          <TodayBones />
        </HomeCard>
        <HomeCard title="To-dos" icon={VIEW_ICONS.todos} height={heightOf(heights, 2)}>
          <TodosBones />
        </HomeCard>
      </div>
    </>
  );
};

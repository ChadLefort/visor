import type { HomeCard as Card, HomeCardKind } from '@visor/shared/home/home-cards';
import { Bone, skeleton } from '@visor/ui/feedback/Skeleton';
import type { FC } from 'react';

import { QuickCaptureBone } from '~/web/todos/QuickCapture';

import { ClockCard } from './ClockCard';
import { CardBones, ReadingBones, Round, ServerBones } from './home-bones';
import { HOME_CARD_INFO } from './home-card-kinds';
import { HomeCardSizeContext, roomIn, todosRoom, useHomeCardSize } from './home-card-size';
import type { MOST_LINES } from './home-shape';
import { useHomeShape } from './home-shape';
import { HomeCard } from './HomeCard';
import { HomeGrid } from './HomeGrid';
import { HomeInvite } from './HomeInvite';

export const WeatherBone: FC = () => (
  <p className="home-weather" aria-hidden="true" data-skeleton="">
    <Bone width={18} height={18} className="bone-round" />
    <Bone width="9em" />
  </p>
);

type BonesProps = { alone?: boolean; rows?: number };

export const NeedsYouBones: FC<BonesProps> = ({ alone, rows }) => (
  <CardBones card={0} kind="detail" alone={alone} rows={rows} lead={<Round />} />
);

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
        kind="line"
        rows={rows}
        lead={
          <span className="home-todo-lead">
            <Bone width={22} height={22} className="bone-icon" />
          </span>
        }
      />
      {capture && <QuickCaptureBone />}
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

const SUMMARY_BONES = ['15em', '11em', '9em'] as const satisfies { length: typeof MOST_LINES };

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

export const HomeSkeleton: FC<HomeSkeletonProps> = (cards) => {
  const { weather, invite } = useHomeShape();

  return (
    <>
      {weather && <WeatherBone />}
      <SummaryBones />
      {invite && <HomeInvite />}
      <HomeGrid {...cards} {...skeleton('Loading Home')}>
        {(card, size) => (
          <HomeCardSizeContext key={card.id} value={size}>
            <SkeletonCard card={card} />
          </HomeCardSizeContext>
        )}
      </HomeGrid>
    </>
  );
};

import { Link } from '@tanstack/react-router';
import type { TodayEvent } from '@visor/shared/needs-you-calendar';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { CalendarCheck } from 'lucide-react';
import type { FC } from 'react';

import { useOpenTarget } from '~/web/tickets/needs-you-target';
import { VIEW_ICONS } from '~/web/views/view-icons';

import { rowsThatFit, useHomeCardSize } from './home-card-size';
import { ConversationLink, HomeCard, HomeEmpty } from './HomeCard';
import { TodayBones } from './HomeSkeleton';
import type { FinishedCron } from './today';

const CRONS = 2;

const EventRow: FC<{ event: TodayEvent }> = ({ event }) => {
  const open = useOpenTarget();

  return (
    <li>
      <Button className="home-row" onPress={() => open(event.target)} {...{ [VIM.item]: true }}>
        <span className="home-row-time mono">{event.label}</span>
        <span className="home-row-text">{event.title}</span>
      </Button>
    </li>
  );
};

type TodayCardProps = {
  events: TodayEvent[];
  crons: FinishedCron[];
  /** Other calendars are still being read, so no events yet doesn't mean a free day. */
  loading?: boolean;
};

/** The rest of today's calendar, then the crons that already ran, each opening where it lives. */
export const TodayCard: FC<TodayCardProps> = ({ events, crons, loading = false }) => {
  // The crons that ran keep up to two rows and events fill the rest, but what's still to come keeps
  // a row when there's any, however short the card.
  const rows = rowsThatFit(useHomeCardSize(), 'line');
  const ran = crons.slice(0, Math.min(CRONS, events.length ? rows - 1 : rows));
  const waiting = loading && !events.length;

  return (
    <HomeCard
      title="Today"
      icon={VIEW_ICONS.calendar}
      busy={waiting}
      link={
        <Link to="/calendar" className="home-card-link" {...{ [VIM.stop]: true }}>
          Calendar
        </Link>
      }
    >
      {waiting && <TodayBones alone rows={rows - ran.length} />}
      <ul className="home-rows" {...{ [VIM.list]: 'controls' }}>
        {events.slice(0, rows - ran.length).map((event) => (
          <EventRow key={event.id} event={event} />
        ))}
        {ran.map(({ cron, chat, view }) => (
          <li key={cron.id}>
            <ConversationLink item={chat} view={view}>
              <span className="home-row-time mono">Done</span>
              <span className="home-row-text home-row-done">{cron.name}</span>
            </ConversationLink>
          </li>
        ))}
      </ul>
      {/* Crons that already ran stay above it; it fills what's left of the card. */}
      {!events.length && !waiting && (
        <HomeEmpty
          icon={CalendarCheck}
          title="Free for the rest of today"
          detail="Nothing else on your calendar."
        />
      )}
    </HomeCard>
  );
};

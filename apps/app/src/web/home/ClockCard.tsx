import type { FC } from 'react';

import { useNow } from '@/web/shared/useNow';

import { HOME_CARD_INFO } from './home-card-kinds';
import { inlineReading, useHomeCardSize } from './home-card-size';
import { HomeCard } from './HomeCard';

const MINUTE = 60_000;
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

// The time and the day as this browser writes them; Visor renders only in the browser.
const clockText = (at: Date) => ({ time: time.format(at), day: day.format(at) });

/** The time and the date, turning over with the minute. */
export const ClockCard: FC = () => {
  // Read each second so the minute turns when the clock's does; the minute alone redraws it.
  const now = new Date(Math.floor(useNow(1000) / MINUTE) * MINUTE);
  const text = clockText(now);
  const { title, icon } = HOME_CARD_INFO.clock;
  const inline = inlineReading(useHomeCardSize());

  return (
    <HomeCard title={title} icon={icon} reading>
      <div className="home-reading" data-inline={inline || undefined}>
        <time className="home-reading-value" dateTime={now.toISOString()}>
          {text.time}
        </time>
        <span>{text.day}</span>
      </div>
    </HomeCard>
  );
};

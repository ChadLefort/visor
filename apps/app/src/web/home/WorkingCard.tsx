import type { Cron } from '@visor/shared/crons';
import type { Dashboard } from '@visor/shared/dashboard';
import { displayTime } from '@visor/ui/display-time';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import type { FC } from 'react';

import { useNow } from '@/web/shared/useNow';
import { isRemote, linkedRowKey, useWorking } from '@/web/tickets/attention';

import { HOME_CARD_INFO } from './home-card-kinds';
import { rowsThatFit, useHomeCardSize } from './home-card-size';
import { HomeCard, HomeEmpty } from './HomeCard';
import { AttentionRow } from './NeedsYouCard';

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

// Today's runs by the clock, later ones with their day.
const runLabel = (at: string, now: number) =>
  new Date(at).toDateString() === new Date(now).toDateString()
    ? clock.format(new Date(at))
    : displayTime(at);

// The crons that run next, soonest first, as the frame's Working card lists them.
const nextCrons = (crons: readonly Cron[] | undefined, now: number) =>
  (crons ?? [])
    .filter((cron) => cron.enabled && cron.nextRunAt && Date.parse(cron.nextRunAt) > now)
    .toSorted((a, b) => (a.nextRunAt ?? '').localeCompare(b.nextRunAt ?? ''));

const CronRow: FC<{ cron: Cron; now: number }> = ({ cron, now }) => (
  <li>
    <span className="home-row home-row-still">
      <span className="home-row-time mono">{cron.nextRunAt && runLabel(cron.nextRunAt, now)}</span>
      <span className="home-row-text">{cron.name}</span>
    </span>
  </li>
);

/** What agents are working on now, here and on linked instances, then the crons that run next. */
export const WorkingCard: FC<{ dashboard: Dashboard }> = ({ dashboard }) => {
  const now = useNow();
  // Rows are as tall as a title over its detail, which a chat's row may need.
  const rows = rowsThatFit(useHomeCardSize(), 'detail');
  const working = useWorking(dashboard);
  const next = nextCrons(dashboard.crons, now);
  const running = working.slice(0, rows);
  const crons = next.slice(0, rows - running.length);
  const { title, icon } = HOME_CARD_INFO.working;

  return (
    <HomeCard
      title={title}
      icon={icon}
      // What's running and doesn't fit is counted, so a short card never reads as idle.
      link={
        working.length > running.length && (
          <span className="home-card-count">{working.length} running</span>
        )
      }
    >
      {working.length + next.length > 0 ? (
        <ul className="home-rows" {...{ [VIM.list]: 'controls' }}>
          {running.map((item) => (
            <AttentionRow
              key={isRemote(item) ? linkedRowKey(item) : item.key}
              item={item}
              dashboard={dashboard}
            />
          ))}
          {crons.map((cron) => (
            <CronRow key={cron.id} cron={cron} now={now} />
          ))}
        </ul>
      ) : (
        <HomeEmpty
          icon={icon}
          title="Nothing running"
          detail="Agents show here while they work, with the crons that run next."
        />
      )}
    </HomeCard>
  );
};

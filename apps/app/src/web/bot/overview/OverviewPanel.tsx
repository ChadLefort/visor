import { useQueries, useQuery } from '@tanstack/react-query';
import { Link, linkOptions } from '@tanstack/react-router';
import type { BotEvent, BotOverview } from '@visor/shared/bot/overview';
import { CONNECTOR_WORDS, NO_CONNECTORS } from '@visor/shared/integrations/connector-words';
import { displayClock, displayTime } from '@visor/shared/time/display-time';
import { relativeTime } from '@visor/ui/display-time';
import { Bone, range, skeleton } from '@visor/ui/feedback/Skeleton';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { toast } from '@visor/ui/toasts/toast';
import {
  AlertCircle,
  AudioLines,
  CalendarClock,
  ChevronRight,
  HeartPulse,
  Plug,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useState } from 'react';
import type { FC, ReactNode } from 'react';
import { Button } from 'react-aria-components';

import { connectorOptions, useConnectorProblems } from '~/web/connectors/connector-hooks';
import { ConnectorMark } from '~/web/connectors/ConnectorMark';
import { CronEditor } from '~/web/crons/CronEditor';
import { useDashboardPart } from '~/web/data/dashboard';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';
import { useRememberedHeights, useRememberHeights } from '~/web/shared/remembered-heights';
import { useNow } from '~/web/shared/useNow';

import { BOT_CONNECTOR_IDS } from '../connector-search';
import type { BotConnector } from '../connector-search';
import { useCheckHeartbeat } from '../heartbeat-hooks';
import { DayLegend, DayTimeline } from './DayTimeline';
import { KIND_ICONS } from './kind-icons';
import { useBotOverview } from './overview-hooks';

import '../assets/overview.css';

const reachWords = (discord: boolean, voice: boolean) => {
  if (discord && voice) return 'Reach Visor on Discord or out loud through Home Assistant.';

  if (discord) return 'Reach Visor on Discord.';

  return voice ? 'Reach Visor out loud through Home Assistant.' : undefined;
};

const Reach: FC = () => {
  const { data: discord, isPending: discordPending } = useQuery(connectorOptions('discord'));
  const { data: home, isPending: homePending } = useQuery(connectorOptions('home-assistant'));
  const [problem] = useConnectorProblems(BOT_CONNECTOR_IDS);

  if (discordPending || homePending) return <Bone width={320} />;

  const words = reachWords(
    discord?.connection.state === 'on',
    home?.connection.state === 'on' && home.voiceKeySet,
  );

  return (
    <p>
      {words}
      {!words && discord?.connection.state === 'off' && (
        <>
          <Link to="/bot/connectors" search={{ connector: 'discord' }}>
            Connect Discord
          </Link>{' '}
          to reach Visor away from the app.
        </>
      )}
      {problem && (
        <>
          {' '}
          {problem.reason}{' '}
          <Link to="/bot/connectors" search={{ connector: problem.connector }}>
            Fix {CONNECTOR_WORDS[problem.connector].name}
          </Link>
        </>
      )}
    </p>
  );
};

type WatchProps = { words?: ReactNode; canCheck: boolean };

const Watch: FC<WatchProps> = ({ words, canCheck }) => {
  const check = useCheckHeartbeat();
  const [adding, setAdding] = useState(false);

  return (
    <section className="overview-watch" aria-label="Now" data-vim-pane data-vim-controls>
      <MascotMark className="overview-mascot" />
      <div className="overview-words">
        {words && <h2>{words}</h2>}
        <Reach />
      </div>
      <div className="overview-actions">
        <Button
          className="button"
          isDisabled={!canCheck || check.isPending}
          onPress={() =>
            check.mutate(undefined, {
              onSuccess: () => toast.success('Checking now'),
              onError: (error) => toast.error("Couldn't check now", { error }),
            })
          }
        >
          Check now
        </Button>
        <Button className="button button-primary" onPress={() => setAdding(true)}>
          <Plus size={16} aria-hidden="true" />
          New cron
        </Button>
      </div>
      {adding && <CronEditor onClose={() => setAdding(false)} />}
    </section>
  );
};

const SECTIONS = [
  { link: linkOptions({ to: '/bot/crons' }), label: 'Crons', icon: CalendarClock },
  { link: linkOptions({ to: '/bot/heartbeat' }), label: 'Heartbeat', icon: HeartPulse },
  { link: linkOptions({ to: '/bot/persona' }), label: 'Persona', icon: Sparkles },
  { link: linkOptions({ to: '/bot/voice' }), label: 'Voice', icon: AudioLines },
  { link: linkOptions({ to: '/bot/connectors' }), label: 'Connectors', icon: Plug },
] as const;

const useSectionNotes = (next: BotOverview['next']) => {
  const crons = useDashboardPart((dashboard) => dashboard.crons).data ?? [];
  const problems = useConnectorProblems(BOT_CONNECTOR_IDS).length;
  const beat = next.find(({ kind }) => kind === 'heartbeat');
  const on = crons.filter(({ enabled }) => enabled).length;

  return {
    Crons: crons.length ? `${on} of ${crons.length} on` : undefined,
    Heartbeat: beat && `Next at ${displayClock(beat.at)}`,
    Connectors: problems ? `${problems} ${problems === 1 ? 'needs' : 'need'} you` : undefined,
    Persona: undefined,
    Voice: undefined,
  };
};

const Sections: FC<{ next: BotOverview['next'] }> = ({ next }) => {
  const notes = useSectionNotes(next);

  return (
    <nav className="overview-sections" aria-label="Bot pages">
      {SECTIONS.map(({ link, label, icon: Icon }) => (
        <Link key={label} {...link}>
          <Icon size={18} aria-hidden="true" />
          <strong>{label}</strong>
          <span data-alert={label === 'Connectors' || undefined}>{notes[label]}</span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      ))}
    </nav>
  );
};

const EventRow: FC<{ event: BotEvent }> = ({ event }) => {
  const Icon = event.failed ? AlertCircle : KIND_ICONS[event.kind];
  const title = `${event.title}, ${displayClock(event.at)}`;

  return (
    <li className="overview-event" data-failed={event.failed || undefined}>
      <Icon size={17} aria-hidden="true" />
      <div>
        <strong>{event.title}</strong>
        {event.detail && <p>{event.detail}</p>}
      </div>
      <div className="overview-event-side">
        <time dateTime={event.at} title={displayTime(event.at)}>
          {displayClock(event.at)}
        </time>
        {event.chat && (
          <Link to="/chat/$key" params={{ key: event.chat }} aria-label={`Open chat: ${title}`}>
            Open chat
          </Link>
        )}
      </div>
    </li>
  );
};

const dayName = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'short',
  day: 'numeric',
});

const byDay = (events: readonly BotEvent[], now: number) => {
  const today = new Date(now).toDateString();
  const days = new Map<string, BotEvent[]>();

  for (const event of events) {
    const date = new Date(event.at);
    const name = date.toDateString() === today ? 'Today' : dayName.format(date);

    days.set(name, [...(days.get(name) ?? []), event]);
  }

  return [...days];
};

const Did: FC<{ events: readonly BotEvent[] }> = ({ events }) => {
  const now = useNow();

  return (
    <section className="bot-card overview-did" aria-label="What it did" data-vim-pane>
      <header>
        <h2>What it did</h2>
        <Link to="/chat" data-vim-stop>
          All chats
        </Link>
      </header>
      {!events.length && <p className="bot-muted">Nothing yet.</p>}
      {byDay(events, now).map(([day, items]) => (
        <div key={day}>
          {day !== 'Today' && <h3>{day}</h3>}
          <ul data-vim-list="controls" aria-label={day}>
            {items.map((event) => (
              <EventRow key={event.id} event={event} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
};

const UpNext: FC<{ next: BotOverview['next'] }> = ({ next }) => {
  const now = useNow();

  return (
    <section
      className="bot-card overview-next"
      aria-label="Up next"
      data-vim-pane
      data-vim-controls
    >
      <header>
        <h2>Up next</h2>
        <Link to="/bot/crons">Crons</Link>
      </header>
      {!next.length && (
        <p className="bot-muted">Nothing planned. Add a cron, or turn on the heartbeat.</p>
      )}
      <ul>
        {next.map(({ id, title, at }) => (
          <li key={id}>
            <time dateTime={at}>{displayClock(at)}</time>
            <div>
              <strong>{title}</strong>
              <p>{relativeTime(at, now)}</p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};

const ConnectorTile: FC<{ connector: BotConnector }> = ({ connector }) => {
  const { data } = useQuery(connectorOptions(connector));
  const { name } = CONNECTOR_WORDS[connector];

  if (!data || data.connection.state === 'off') return null;

  const failed = data.connection.state === 'error';

  return (
    <Link
      to="/bot/connectors"
      search={{ connector }}
      className="overview-tile"
      aria-label={`${name}: ${data.connection.text}`}
      title={`${name}: ${data.connection.text}`}
    >
      <ConnectorMark connector={connector} />
      {failed && <AlertCircle size={15} aria-hidden="true" />}
    </Link>
  );
};

const Connected: FC = () => {
  const none = useQueries({
    queries: BOT_CONNECTOR_IDS.map((connector) => connectorOptions(connector)),
    combine: (results) => results.every(({ data }) => data?.connection.state === 'off'),
  });

  return (
    <section
      className="bot-card overview-connected"
      aria-label="Connected"
      data-vim-pane
      data-vim-controls
    >
      <header>
        <h2>Connected</h2>
        <Link to="/bot/connectors">Connectors</Link>
      </header>
      {none ? (
        <>
          <p className="bot-muted">{NO_CONNECTORS.note}</p>
          <Link to="/bot/connectors" className="button">
            {NO_CONNECTORS.action}
          </Link>
        </>
      ) : (
        <div className="overview-tiles">
          {BOT_CONNECTOR_IDS.map((connector) => (
            <ConnectorTile key={connector} connector={connector} />
          ))}
        </div>
      )}
    </section>
  );
};

const DAY_HEIGHT = 'bot:overview-day';
const CARD_HEIGHTS = 'bot:overview';

const CardBones: FC<{ title: string; rows: number; height: number | undefined }> = ({
  title,
  rows,
  height,
}) => (
  <section className="bot-card" style={height ? { blockSize: height, overflow: 'hidden' } : {}}>
    <header>
      <h2>{title}</h2>
    </header>
    {range(rows).map((index) => (
      <Bone key={index} height={44} className="bone-box" />
    ))}
  </section>
);

const OverviewSkeleton: FC = () => {
  const [day] = useRememberedHeights(DAY_HEIGHT) ?? [];
  const [did, next, connected] = useRememberedHeights(CARD_HEIGHTS) ?? [];

  return (
    <div className="overview-loading" {...skeleton('Loading what Visor is up to')}>
      <CardBones title="Today" rows={3} height={day} />
      <div className="overview-columns">
        <CardBones title="What it did" rows={5} height={did} />
        <div className="overview-side">
          <CardBones title="Up next" rows={3} height={next} />
          <CardBones title="Connected" rows={1} height={connected} />
        </div>
      </div>
    </div>
  );
};

export const OverviewPanel: FC = () => {
  const overview = useBotOverview();
  const [cards, setCards] = useState<HTMLElement | null>(null);
  const { data } = overview;

  useRememberHeights(DAY_HEIGHT, data ? cards : null, { items: '.overview-day' });
  useRememberHeights(CARD_HEIGHTS, data ? cards : null, { items: '.overview-columns .bot-card' });

  return (
    <div ref={setCards} className="overview">
      <Watch
        words={overview.isPending ? <Bone width={300} /> : data?.watch}
        canCheck={data?.canCheck ?? false}
      />
      <Sections next={data?.next ?? []} />
      {overview.error && <QueryErrorNotice query={overview} />}
      {overview.isPending && <OverviewSkeleton />}
      {data && (
        <>
          {data.day.rows.length > 0 && (
            <section className="bot-card overview-day" aria-label="Today" data-vim-pane>
              <header>
                <h2>Today</h2>
                <DayLegend day={data.day} />
              </header>
              <DayTimeline day={data.day} />
            </section>
          )}
          <div className="overview-columns">
            <Did events={data.did} />
            <div className="overview-side">
              <UpNext next={data.next} />
              <Connected />
            </div>
          </div>
        </>
      )}
    </div>
  );
};

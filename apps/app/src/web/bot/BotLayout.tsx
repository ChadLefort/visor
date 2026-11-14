import { Link, Outlet } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/dashboard';
import { entriesOf } from '@visor/shared/memory';
import { DiscordIcon, HomeAssistantIcon } from '@visor/ui/BrandIcons';
import { Bone } from '@visor/ui/Skeleton';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { AudioLines, Brain, CalendarClock, HeartPulse, Plug, Sparkles } from 'lucide-react';
import type { FC } from 'react';

import { useDashboard } from '@/web/data/dashboard';
import type { DashboardSearch } from '@/web/router/search';

import { useMemory } from './memory-hooks';
import './assets/bot.css';

const discordState = (discord: Dashboard['discord']) => {
  if (!discord) return { state: 'off', label: 'Discord not set up' };

  if (discord.error) return { state: 'error', label: "Discord didn't connect" };

  if (!discord.connected) return { state: 'off', label: 'Connecting to Discord' };

  return { state: 'on', label: `On Discord as ${discord.bot}` };
};

// Only shown once it's set up; most days the home is just there.
const homeState = (home: Dashboard['homeAssistant']) => {
  if (!home) return undefined;

  if (!home.connected) return { state: 'error', label: "Can't reach Home Assistant" };

  return { state: 'on', label: 'Home Assistant connected' };
};

const useBotSummary = () => {
  const dashboard = useDashboard().data;
  const memory = useMemory().data;
  const crons = dashboard?.crons ?? [];

  return {
    loaded: Boolean(dashboard),
    discord: discordState(dashboard?.discord),
    home: homeState(dashboard?.homeAssistant),
    crons: dashboard ? crons.length : undefined,
    on: crons.filter((cron) => cron.enabled).length,
    memories: memory ? entriesOf(memory.user).length + entriesOf(memory.memory).length : undefined,
  };
};

type BotSummary = ReturnType<typeof useBotSummary>;

const cronLabel = ({ crons, on }: BotSummary) => {
  if (!crons) return 'No crons yet';

  return `${on} of ${crons} ${crons === 1 ? 'cron' : 'crons'} on`;
};

const BotHeader: FC<{ summary: BotSummary }> = ({ summary }) => (
  <header>
    <h1 id="bot-title" className="sr-only">
      Visor
    </h1>
    <ul className="bot-facts" aria-label="Visor at a glance">
      {/* Until the dashboard loads, "not set up" and "no crons" would be wrong, so they hold their place. */}
      <li data-state={summary.discord.state}>
        <DiscordIcon size={16} />
        {summary.loaded ? summary.discord.label : <Bone width={113} />}
      </li>
      {/* Until the dashboard says, Home Assistant counts as set up, as an owner who has it has it. */}
      {!summary.loaded && (
        <li>
          <HomeAssistantIcon size={16} />
          <Bone width={169} />
        </li>
      )}
      {summary.home && (
        <li data-state={summary.home.state}>
          <HomeAssistantIcon size={16} />
          {summary.home.label}
        </li>
      )}
      <li>{summary.loaded ? cronLabel(summary) : <Bone width={93} />}</li>
      <li>
        {summary.memories === undefined ? (
          <Bone width={74} />
        ) : (
          `${summary.memories} ${summary.memories === 1 ? 'memory' : 'memories'}`
        )}
      </li>
    </ul>
  </header>
);

// A count holds a badge's place until it loads, and none shows for nothing.
const TabCount: FC<{ count: number | undefined }> = ({ count }) => {
  if (count === undefined)
    return (
      <span className="bot-tab-count">
        <Bone width="1ch" />
      </span>
    );

  return count ? <span className="bot-tab-count">{count}</span> : null;
};

const BotTabs: FC<{ summary: BotSummary }> = ({ summary }) => {
  const tabs = [
    { to: '/bot', label: 'Crons', icon: CalendarClock, count: summary.crons },
    { to: '/bot/heartbeat', label: 'Heartbeat', icon: HeartPulse },
    { to: '/bot/persona', label: 'Persona', icon: Sparkles },
    { to: '/bot/voice', label: 'Voice', icon: AudioLines },
    { to: '/bot/memory', label: 'Memory', icon: Brain, count: summary.memories },
    { to: '/bot/connectors', label: 'Connectors', icon: Plug },
  ] as const;

  return (
    <nav className="bot-tabs" aria-label="Bot sections" {...{ [VIM.tabs]: true }}>
      {tabs.map((tab) => (
        <Link
          key={tab.to}
          to={tab.to}
          // The crons filter stays with the crons.
          search={({ show: _show, ...previous }: DashboardSearch & { show?: string | string[] }) =>
            previous
          }
          activeOptions={{ exact: true, includeSearch: false }}
          activeProps={{ 'aria-current': 'page' }}
          className="bot-tab"
        >
          <tab.icon size={16} aria-hidden="true" />
          {tab.label}
          {'count' in tab && <TabCount count={tab.count} />}
        </Link>
      ))}
    </nav>
  );
};

// Visor as a bot: what it runs on a schedule, who it is, what it remembers and where it talks.
export const BotLayout: FC = () => {
  const summary = useBotSummary();

  return (
    <section className="bot-view" aria-labelledby="bot-title">
      <BotHeader summary={summary} />
      <BotTabs summary={summary} />
      <Outlet />
    </section>
  );
};

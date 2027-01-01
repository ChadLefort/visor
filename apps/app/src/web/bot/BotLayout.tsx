import { Link, Outlet, useLocation } from '@tanstack/react-router';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import type { FC } from 'react';

import { useConnectorProblems } from '~/web/connectors/connector-hooks';
import { PageActionsSlot } from '~/web/panels/page-bar-slot';
import { PageBar } from '~/web/panels/PageBar';
import { PageTabs } from '~/web/panels/PageTabs';
import type { DashboardSearch } from '~/web/router/search';

import { BOT_CONNECTOR_IDS } from './connector-search';

import './assets/bot.css';

const TABS = [
  { to: '/bot', label: 'Overview' },
  { to: '/bot/crons', label: 'Crons' },
  { to: '/bot/heartbeat', label: 'Heartbeat' },
  { to: '/bot/persona', label: 'Persona' },
  { to: '/bot/voice', label: 'Voice' },
  { to: '/bot/connectors', label: 'Connectors' },
] as const;

const EXACT = { exact: true, includeSearch: false };

const workspaceSearch = ({ zen, terminal, project, link, prompt }: DashboardSearch) => ({
  zen,
  terminal,
  project,
  link,
  prompt,
});

const useCurrentTab = () => useLocation({ select: ({ pathname }) => pathname.replace(/\/$/, '') });

const ConnectorsAlert: FC = () =>
  useConnectorProblems(BOT_CONNECTOR_IDS).length > 0 && (
    <AlertCircle size={15} className="bot-tab-alert" role="img" aria-label="Needs you" />
  );

const BotTabs: FC = () => {
  const current = useCurrentTab();

  return (
    <PageTabs label="Bot sections" current={current}>
      {TABS.map(({ to, label }) => (
        <Link key={to} to={to} search={workspaceSearch} activeOptions={EXACT} className="segment">
          {label}
          {to === '/bot/connectors' && <ConnectorsAlert />}
        </Link>
      ))}
    </PageTabs>
  );
};

const BackToBot: FC = () => {
  const current = useCurrentTab();
  const tab = TABS.find(({ to }) => to === current && to !== '/bot');

  return (
    tab && (
      <Link to="/bot" search={workspaceSearch} className="bot-back" aria-label="Back to Bot">
        <ArrowLeft size={18} aria-hidden="true" />
        {tab.label}
      </Link>
    )
  );
};

export const BotLayout: FC = () => {
  const [actions, setActions] = useState<HTMLElement | null>(null);

  return (
    <section className="page page-wide bot-view" aria-labelledby="bot-title">
      <PageBar
        title="Bot"
        titleId="bot-title"
        actions={<div ref={setActions} className="page-bar-actions" />}
      >
        <BackToBot />
        <BotTabs />
      </PageBar>
      <PageActionsSlot value={actions}>
        <Outlet />
      </PageActionsSlot>
    </section>
  );
};

import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute } from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard, withSections } from '@visor/shared/home/dashboard.fixture';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { openPage } from '~/web/testing/page.fixture';

import { WorkspacePage } from './WorkspacePage';

const PROJECT = '/projects/chambers';
const base = activitySnapshot('waiting', '');

const chat: Ticket = {
  ...base.ticket,
  key: 'chat-split',
  kind: 'chat',
  summary: 'Rework the chamber loader',
};

const staged: Ticket = { ...chat, kind: 'coding', repository: PROJECT };

const listing = (item: Ticket): Dashboard =>
  withSections(
    item.kind === 'chat'
      ? { ...dashboard, chats: [item] }
      : { ...dashboard, tickets: [item], chats: [] },
  );

const snapshotOf = (item: Ticket): ConversationSnapshot => ({
  ...base,
  ticket: item,
  messages: [
    { id: 'ask', role: 'user', text: 'Rework the chamber loader. Split it up.' },
    { id: 'plan', role: 'assistant', text: 'Here is a split into two conversations.' },
  ],
  split: {
    mode: 'chat',
    proposal: {
      lines: [
        { id: 'loader', title: 'Split the loader', brief: 'The loader.' },
        { id: 'tests', title: 'Update the tests', brief: 'The tests.' },
      ],
    },
    runs: [],
  },
});

const FollowItem = () => (
  <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
    <WorkspacePage tickets={{ open: false, setOpen: () => {} }} />
  </div>
);

const at = new URLSearchParams(location.search).get('at') ?? `/chat/${chat.key}`;
const first = at.startsWith('/work') ? staged : chat;

const client = new QueryClient({
  defaultOptions: { queries: { enabled: false, retry: false, refetchOnWindowFocus: false } },
});

const show = (item: Ticket) => {
  client.setQueryData(DASHBOARD_KEY, listing(item));
  client.setQueryData(snapshotKey(item.key), snapshotOf(item));
};

show(first);
client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
client.setQueryData(SETTINGS_KEY, settingsFixture);
client.setQueryData(modelCatalogKey(chat.key), {
  models: [base.agent.model],
  workspace: { path: null, branch: null },
});

const root = createRootRoute();

const workspace = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  component: FollowItem,
  validateSearch: DashboardSearchSchema,
});

const pages = ['/work', '/work/$key', '/chat', '/chat/$key'].map((path) =>
  createRoute({ getParentRoute: () => workspace, path }),
);

const router = await openPage(root.addChildren([workspace.addChildren(pages)]), {
  route: at,
  client,
});

Object.assign(window, {
  changeKind: () => show(first === chat ? staged : chat),
  fixtureLocation: () => ({ path: router.state.location.pathname, entries: router.history.length }),
});

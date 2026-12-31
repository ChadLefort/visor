import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { RunHeader } from '~/web/runs/header/RunHeader';
import { openPage } from '~/web/testing/page.fixture';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

const CHAT_KEY = 'chat-12345678-1234-4234-8234-123456789abc';
const CHAT_PULL = 'https://github.com/acme/bookshop/pull/1329';

const chat: Ticket = {
  ...generalTicket,
  key: CHAT_KEY,
  kind: 'chat',
  summary: 'Update the settings page for the new layout',
  repository: '/repos/bookshop',
  linkedTicket: { key: 'PROJ-5334' },
  pullRequest: { number: 1329, url: CHAT_PULL },
  pullRequests: [{ number: 1329, url: CHAT_PULL }],
};

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

const Fixture = () => {
  useVimNavigation();

  return (
    <main id="main-content">
      <RunHeader ticket={chat} />
      <p>Rebased onto main and pushed the empty-state fix.</p>
    </main>
  );
};

const root = createRootRoute({
  component: () => (
    <ContextMenuProvider>
      <Fixture />
    </ContextMenuProvider>
  ),
});

await openPage(root, { client });

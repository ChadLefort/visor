import type { Ticket } from '@visor/shared/chats/ticket';
import { GIT_ROUTES } from '@visor/shared/git/git';
import gitFixtures from '@visor/shared/git/git.fixtures.json';

import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

const PATCH = [
  'diff --git a/src/login.ts b/src/login.ts',
  '--- a/src/login.ts',
  '+++ b/src/login.ts',
  '@@ -1,3 +1,4 @@',
  ' const keep = 1;',
  '-const gone = 2;',
  '+const come = 2;',
  '+const more = 3;',
  ' const end = 4;',
  '',
].join('\n');

const UPLOAD = 'a'.repeat(32);

const { status, commit, graph } = gitFixtures;

const LOGIN = { path: 'src/login.ts', change: 'modified', added: 2, removed: 1 };

type DiffChatOptions = { patch?: string; committed?: string; ticket?: Partial<Ticket> };

export const openDiffChat = async ({
  patch = PATCH,
  committed = PATCH,
  ticket = {},
}: DiffChatOptions = {}) => {
  const shown = { ...chatTicket, repository: '/work/app', ...ticket };

  const chat = await openChat(
    conversationFixture({ ticket: shown }),
    {
      [GIT_ROUTES.status.path]: { ...status, unstaged: [LOGIN] },
      [GIT_ROUTES.graph.path]: graph,
      [GIT_ROUTES.commit.path]: { ...commit, files: [LOGIN] },
      [GIT_ROUTES.commitFile.path]: { ...gitFixtures.file, path: LOGIN.path, patch: committed },
      '/api/uploads': {
        id: UPLOAD,
        name: 'notes.txt',
        size: 5,
        path: `/uploads/${UPLOAD}/notes.txt`,
      },
      '/api/tickets/chat-1/diff': {
        available: true,
        scope: 'working',
        patch,
        branch: 'fix-login',
        base: 'abc',
        untracked: [],
        capturedAt: '2026-12-20T10:00:00.000Z',
      },
    },
    dashboardFixture({ chats: [shown] }),
  );

  await chat.sees('Reply to Visor...');

  return chat;
};

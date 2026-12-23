import { afterEach, expect, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { AppDefinition } from '@visor/cli-shared/app/definition';
import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import { fixtureBackend } from '@visor/cli-shared/chat/backend/backend.fixture';
import {
  chatTicket,
  conversationFixture,
  dashboardFixture,
} from '@visor/cli-shared/chat/backend/conversation.fixture';
import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { usageFixture } from '@visor/cli-shared/features/ai-usage/client.fixture';
import type { ProviderResult } from '@visor/cli-shared/features/ai-usage/types';
import { githubFixture, pullFixture } from '@visor/cli-shared/features/github/client.fixture';
import { writeJsonFile } from '@visor/cli-shared/json-file';
import { workspaceFiles } from '@visor/cli-shared/managed/workspace-files';
import { readProcessOwner } from '@visor/cli-shared/process/process-owner';
import { worktreesFixture } from '@visor/cli-shared/views/worktrees/worktrees.fixture';
import { ticketPath } from '@visor/shared/chats/ticket-path';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import type { JiraIssue } from '@visor/shared/jira/jira-panel';

const definition: AppDefinition = {
  sections: [],
  views: sharedViews,
};

const originalEnv = { ...process.env };

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();

  restoreEnv(originalEnv);
});

const openHome = async (given: Partial<Parameters<typeof openShell>[0]> = {}) => {
  const page = await openShell({ definition, initialView: { name: 'main-menu' }, ...given });

  cleanups.push(page.leave);

  return page;
};

const serveFrom = async (workspace: string, port: number) => {
  const owner = await readProcessOwner(process.pid);

  if (!owner) throw new Error('This process has no owner to record.');

  writeJsonFile((await workspaceFiles(workspace)).state, {
    services: [{ service: 'api', port, origin: `http://127.0.0.1:${port}`, ...owner }],
  });
  await mkdir(dirname(sharedStatePath('managed-ports.json')), { recursive: true });
  writeJsonFile(sharedStatePath('managed-ports.json'), {
    reservations: [{ workspace, ports: [port], owners: [owner] }],
  });
};

const claude: ProviderResult = {
  id: 'anthropic',
  family: 'anthropic',
  name: 'Claude Code',
  status: 'success',
  limits: [
    { label: '5-hour limit', kind: 'window', percentage: 34, resetLabel: null, resetAt: null },
    { label: 'Weekly limit', kind: 'window', percentage: 62, resetLabel: null, resetAt: null },
  ],
};

test('pull requests that need you say what they need, and open on their page', async () => {
  const { github } = githubFixture({
    mine: [
      pullFixture(405, 'Load every test in one query', { checks: 'failed' }),
      pullFixture(406, 'Still being written', { draft: true }),
    ],
    reviews: [pullFixture(412, 'Keep the login path', { author: 'glados', review: 'required' })],
  });

  const page = await openHome({ github });

  await page.sees('Needs you  2');
  await page.sees('Fix checks Load every test in one query');
  expect(await page.frame()).not.toContain('Still being written');
  await page.click('Keep the login path');
  await page.sees('What 412 does.');
  await page.press('q');
  await page.sees('Needs you  2');
});

test('a chat that waits on you is listed with its question, and opens', async () => {
  const backend = fixtureBackend();
  const ticket = { ...chatTicket, question: 'Which page should it open?' };

  cleanups.push(backend.close);
  backend.show('/api/events', dashboardFixture({ chats: [ticket] }));
  backend.show(`${ticketPath(ticket.key)}/events`, conversationFixture({ ticket }));

  const page = await openHome({ chats: backend.chats, github: githubFixture({}).github });

  await page.sees('Which page should it open?');
  await page.click('Fix the login redirect');
  await page.sees('The redirect drops the path.');
});

test('a chat that waits on you comes before a long list of pull requests', async () => {
  const backend = fixtureBackend();
  const ticket = { ...chatTicket, question: 'Which page should it open?' };

  const mine = Array.from({ length: 9 }, (_, index) =>
    pullFixture(index + 1, `Chamber ${index + 1}`, { checks: 'failed' }),
  );

  cleanups.push(backend.close);
  backend.show('/api/events', dashboardFixture({ chats: [ticket] }));

  const page = await openHome({ chats: backend.chats, github: githubFixture({ mine }).github });

  await page.sees('3 more');
  await page.sees('Which page should it open?');
});

test("another repository's worktrees stay off Home", async () => {
  const fixture = await worktreesFixture();

  cleanups.push(fixture.remove);

  const page = await openHome({ managed: fixture.managed });

  await page.sees('No managed worktrees running.');
});

test('needs past the first seven wait behind a row that opens', async () => {
  const mine = Array.from({ length: 9 }, (_, index) =>
    pullFixture(index + 1, `Chamber ${index + 1}`, { checks: 'failed' }),
  );

  const page = await openHome({ github: githubFixture({ mine }).github });

  await page.sees('Chamber 7');
  expect(await page.frame()).not.toContain('Chamber 8');
  await page.click('2 more');
  await page.sees('Chamber 9');
});

test('a source that fails says so beside what the others found, and r reads it again', async () => {
  const answers: { ok: false; error: string }[] = [{ ok: false, error: 'The board is closed.' }];

  const page = await openHome({
    definition: {
      ...definition,
      jira: {
        issues: async () => answers.pop() ?? { ok: true as const, data: [] as JiraIssue[] },
        view: () => ({ name: 'main-menu' }),
        board: DEFAULT_JIRA_BOARD,
      },
    },
    github: githubFixture({ mine: [pullFixture(405, 'Load every test', { checks: 'failed' })] })
      .github,
  });

  await page.sees('Jira: The board is closed.');
  await page.sees('Load every test');
  await page.press('r');
  await page.gone('Jira: The board is closed.');
});

test('a running worktree opens on the Worktrees page, unfolded', async () => {
  const fixture = await worktreesFixture();
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const { port = 0 } = server;

  cleanups.push(fixture.remove, () => server.stop(true));
  await serveFrom(join(fixture.root, 'hosted'), port);

  const page = await openHome({
    managed: fixture.managed,
    worktree: { repo: fixture.repo, root: fixture.root },
  });

  await page.sees(`api :${port}`);
  await page.sees('1 service up');
  await page.click('hosted');
  await page.sees('Port 3001');
});

test('a usage bar shows the fullest limit, and opens AI usage', async () => {
  const page = await openHome({ usage: usageFixture(() => [claude]) });

  await page.sees('Weekly');
  expect(await page.frame()).not.toContain('5-hour');
  await page.click('Claude Code');
  await page.sees('Limit to watch');
});

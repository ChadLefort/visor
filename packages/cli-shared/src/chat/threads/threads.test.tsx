import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { AgentComment } from '@visor/shared/chats/ticket';

import { chatTicket, conversationFixture, dashboardFixture } from '../backend/conversation.fixture';
import { openDiffChat } from '../review/diff-chat.fixture';

let chat: Awaited<ReturnType<typeof openDiffChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (options?: Parameters<typeof openDiffChat>[0]) => {
  chat = await openDiffChat(options);

  return chat;
};

const EDITOR = 'What should change here?';

const AGENT: AgentComment = {
  id: 'c-1',
  path: 'src/login.ts',
  line: 2,
  endLine: 3,
  text: 'These two could be one.',
  at: '2026-12-20T10:00:00.000Z',
};

const openFile = async (options?: Parameters<typeof openDiffChat>[0]) => {
  const opened = await open(options);

  await opened.press('g', { ctrl: true });
  await opened.click('login.ts');
  await opened.sees('const more = 3;');

  return opened;
};

const contentOf = (message: unknown) => String(Object(message).content);

test("opens the agent's comment on its line, answers it there, and resolves it", async () => {
  const ticket = {
    agentComments: [AGENT],
    commentReplies: [{ id: 'r-1', to: 'c-1', text: 'Say so and I will.', at: AGENT.at }],
  };

  const { click, gone, press, rowOf, sees, sent, showDashboard, type } = await open({ ticket });

  await sees('Review · 1 open thread');
  await click('src/login.ts:2');
  await sees('These two could be one.');
  await sees('Say so and I will.');

  expect(await rowOf('const more = 3;')).toBeLessThan(await rowOf('These two could be one.'));
  expect(await rowOf('These two could be one.')).toBeLessThan(await rowOf('const end = 4;'));

  await press('R');
  await sees('Reply on src/login.ts:3');
  await type('Please do.');
  await sees('Please do.');
  await press('o', { ctrl: true });

  const content = contentOf(await sent('messages'));

  expect(content).toContain('replying to “These two could be one.”');
  expect(content).toContain('<!-- comment: c-1 -->');
  expect(content).toContain('Please do.');

  await gone('Reply on src/login.ts:3');
  await sees('You');
  await sees('Please do.');

  await press('c');
  expect(await sent('code-comment')).toEqual({ action: 'resolve', id: 'c-1' });
  await gone('1 open thread');
  await sees('Resolved');

  showDashboard(
    dashboardFixture({
      chats: [
        {
          ...chatTicket,
          ...ticket,
          repository: '/work/app',
          resolvedComments: [{ id: 'c-1', reason: 'Merged them', at: AGENT.at }],
        },
      ],
    }),
  );
  await sees('Resolved: Merged them');
  await press('x');
  await gone('These two could be one.');
});

test("Space s goes to a chat's open threads, and Enter opens one on its line", async () => {
  const { enter, press, sees } = await open({ ticket: { agentComments: [AGENT] } });

  await sees('Review · 1 open thread');
  await press('k', { ctrl: true });
  await press(' ');
  await sees('Subagents and runs');
  await press('s');
  await sees('enter Open');
  await enter();
  await sees('These two could be one.');
});

test('a refused change leaves the comment as it was', async () => {
  const { click, press, refuse, sees } = await open({ ticket: { agentComments: [AGENT] } });

  refuse('code-comment', 'That comment is gone.');
  await click('src/login.ts:2');
  await sees('c Resolve');
  await press('x');
  await sees('That comment is gone.');
  await sees('These two could be one.');
});

test('a comment sent now stays on its line, also after you leave, until you dismiss it', async () => {
  const { click, gone, leave, press, sees, sent, type } = await openFile();

  await click('const more = 3;');
  await press('r');
  await sees(EDITOR);
  await type('Why three?');
  await sees('Why three?');
  await click('ctrl+o Send now');

  const content = contentOf(await sent('messages'));

  expect(content).toContain('`src/login.ts` new line 3');
  expect(content).toContain('Why three?');
  await sees('Sent to Fix the login redirect');
  await gone('Goes with your next message');
  await sees('Review · 1 open thread');
  await leave();

  const again = await openFile();

  await again.sees('Why three?');
  await again.click('Dismiss');
  await again.gone('Why three?');
  await again.gone('open thread');
});

test('a comment that goes with your next message stays on its line once it is sent', async () => {
  const { enter, gone, press, sees, sent, type } = await openFile();

  await press('r');
  await sees(EDITOR);
  await type('Keep this one.');
  await enter();
  await sees('Goes with your next message');
  await press('i');
  await sees('enter Send');
  await enter();
  await sent('messages');
  await gone('Goes with your next message');
  await sees('Review · 1 open thread');
});

test('a comment sent now leaves what is in the message box, with its files', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-threads-'));
  const notes = join(folder, 'notes.txt');

  await writeFile(notes, 'Notes');

  const { click, gone, paste, press, sees, sent, type } = await open();

  await paste(notes);
  await sees('ctrl+s Attach file');
  await press('s', { ctrl: true });
  await sees('notes.txt');
  await type('Not yet');
  await sees('Not yet');
  await press('g', { ctrl: true });
  await click('login.ts');
  await sees('const more = 3;');
  await press('r');
  await sees(EDITOR);
  await type('Why three?');
  await sees('Why three?');
  await press('o', { ctrl: true });

  const content = contentOf(await sent('messages'));

  expect(content).toContain('Why three?');
  expect(content).not.toContain('notes.txt');
  expect(content).not.toContain('Not yet');
  await gone(EDITOR);
  await sees('Not yet');
  await sees('notes.txt');
});

test('sends the whole review with a note, and gives both back when it is refused', async () => {
  const { allow, click, enter, gone, press, refuse, sees, sentAll, type } = await openFile();

  await press('r');
  await sees(EDITOR);
  await type('Keep this one.');
  await enter();
  await sees('s Send review');
  refuse('messages', 'Visor is busy.');
  await press('s');
  await sees('Send review to Visor');
  await type('Nearly there.');
  await sees('Nearly there.');
  await enter();
  await sentAll('messages', 1);
  await sees('Visor is busy.');
  await sees('Goes with your next message');
  await sees('Nearly there.');

  allow('messages');
  await click('Nearly there.');
  await sees('enter Send');
  await enter();

  const [refused, went] = await sentAll('messages', 2);

  expect(contentOf(went)).toContain('Nearly there.\n\n### 1. `src/login.ts` new line 1');
  expect(Object(went).requestId).toBe(Object(refused).requestId);
  await gone('Goes with your next message');
});

test('n goes from comment to comment, and one the diff leaves out still shows', async () => {
  const { gone, press, sees, wasSent } = await openFile({
    ticket: {
      agentComments: [
        { ...AGENT, id: 'far', line: 90, endLine: 90, text: 'Far below.' },
        { ...AGENT, id: 'first', line: 1, endLine: 1, text: 'Up here.' },
        AGENT,
      ],
    },
  });

  await sees('On lines this diff doesn’t show');
  await sees('src/login.ts:90');
  await press('n');
  await press('n');
  await press('x');
  await gone('These two could be one.');
  expect(wasSent('code-comment')).toBe(true);
  await sees('Up here.');
  await sees('Far below.');
});

const TIDY = {
  ...chatTicket,
  key: 'chat-2',
  summary: 'Tidy the login',
  repository: '/work/app',
  agentComments: [AGENT],
};

const BOTH = dashboardFixture({ chats: [{ ...chatTicket, repository: '/work/app' }, TIDY] });

test("a reply to another chat's comment waits on its thread, and goes with the next message", async () => {
  const { click, enter, gone, press, sees, sent, showDashboard, type } = await openFile();

  showDashboard(BOTH);
  await click('These two could be one.');
  await sees('R Reply');
  await press('R');
  await sees('Reply...');
  await type('Go on.');
  await sees('Go on.');
  await enter();
  await sees('You  Goes with your next message');
  await sees('Go on.');
  await sees('login.ts:3   Go on.');
  await press('i');
  await sees('enter Send');
  await enter();
  expect(contentOf(await sent('messages'))).toContain('Go on.');
  await gone('Goes with your next message');
  await click('login.ts');
  await sees('These two could be one.');
  await sees('Go on.');
});

test('a reply that waits in another chat says which one', async () => {
  const { click, enter, press, sees, show, showDashboard, type } = await openFile();

  show(conversationFixture({ ticket: TIDY }));
  showDashboard(BOTH);
  await click('These two could be one.');
  await sees('R Reply');
  await press('R');
  await sees('Reply...');
  await type('Go on.');
  await sees('Go on.');
  await enter();
  await sees('You  Goes with your next message');
  await press('o');
  await sees('Tidy the login');
  await click('src/login.ts:2');
  await sees('You  Waits in Fix the login redirect');
  await sees('Go on.');
});

test("another chat's comment is answered in that chat", async () => {
  const { click, posted, press, sees, showDashboard, type } = await openFile();

  showDashboard(BOTH);
  await click('These two could be one.');
  await sees('R Reply');
  await press('R');
  await sees('Send now goes to Tidy the login');
  await type('Go on.');
  await sees('Go on.');
  await press('o', { ctrl: true });
  expect(contentOf(await posted('/api/tickets/chat-2/messages'))).toContain('Go on.');
  await sees('You');
});

test('a half-written comment is still there when you come back to its lines', async () => {
  const { click, gone, press, sees, show, showDashboard, searchFor, type } = await openFile();
  const other = { ...chatTicket, key: 'chat-2', summary: 'Tidy the login' };

  show(conversationFixture({ ticket: other }));
  showDashboard(dashboardFixture({ chats: [{ ...chatTicket, repository: '/work/app' }, other] }));

  await click('const more = 3;');
  await press('r');
  await sees(EDITOR);
  await type('Half a thought');
  await sees('Half a thought');
  await press('k', { ctrl: true });
  await sees('j/k Move');
  await press('r');
  await sees('Half a thought');

  await press('p', { ctrl: true });
  await searchFor('Tidy the');
  await sees('Tidy the login');
  await click('Tidy the login');
  await gone('Half a thought');
  await press('p', { ctrl: true });
  await searchFor('Fix the login');
  await click('Fix the login redirect');
  await press('g', { ctrl: true });
  await click('login.ts');
  await sees('const more = 3;');
  await click('const more = 3;');
  await press('r');
  await sees('Half a thought');
});

test('a message that comes back keeps its id when a comment is sent before it goes again', async () => {
  const { allow, click, enter, press, refuse, sees, sentAll, type } = await open();

  refuse('messages', 'The answer never came.');
  await type('Rename it');
  await enter();
  await sees('The answer never came.');
  await sees('Rename it');
  allow('messages');

  await press('g', { ctrl: true });
  await click('login.ts');
  await sees('const more = 3;');
  await press('r');
  await sees(EDITOR);
  await type('Why three?');
  await sees('Why three?');
  await press('o', { ctrl: true });
  await sentAll('messages', 2);
  await sees('Sent to Fix the login redirect');
  await press('i');
  await sees('enter Send');
  await enter();

  const [first, comment, again] = await sentAll('messages', 3);

  expect(again).toEqual(first);
  expect(contentOf(comment)).toContain('Why three?');
});

test('ctrl+c in the diff closes it or stops the reply, and keeps a half-written comment', async () => {
  const { click, gone, press, sees, sent, show, type } = await openFile();
  const ticket = { ...chatTicket, repository: '/work/app', status: 'running' as const };

  await click('const more = 3;');
  await press('r');
  await sees(EDITOR);
  await type('Half a thought');
  await sees('Half a thought');
  await press('k', { ctrl: true });
  await sees('j/k Move');
  await press('c', { ctrl: true });
  await gone('const more = 3;');
  await sees('Half a thought');

  show(conversationFixture({ ticket }));
  await sees('ctrl+c Stop');
  await press('c', { ctrl: true });
  expect(await sent('stop')).toEqual({});
  await sees('Half a thought');
});

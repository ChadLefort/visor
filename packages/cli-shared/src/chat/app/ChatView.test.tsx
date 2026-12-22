import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from './chat-driver.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (
  changes: Partial<ConversationSnapshot> = {},
  answers?: Record<string, unknown>,
) => {
  chat = await openChat(conversationFixture(changes), answers);
  await chat.sees('Fix the login redirect');

  return chat;
};

const readCall: ConversationSnapshot['messages'] = [
  { id: 'asked', role: 'user', text: 'What does the redirect do?' },
  {
    id: 'call',
    role: 'tool',
    text: '',
    toolName: 'bash',
    toolCallId: 'one',
    toolPhase: 'call',
    toolArguments: JSON.stringify({ command: 'cat src/login.ts' }),
  },
  {
    id: 'result',
    role: 'tool',
    text: 'return redirect(next)',
    toolName: 'bash',
    toolCallId: 'one',
    toolPhase: 'result',
  },
];

test('sends what is typed and shows the reply as it comes', async () => {
  const { type, enter, sent, sees, show } = await open();

  await type('Fix it');
  await sees('Fix it');
  await enter();

  expect(await sent('messages')).toMatchObject({ content: 'Fix it' });
  await sees('Reply to Visor...');

  show(
    conversationFixture({ ticket: { ...chatTicket, status: 'running' }, partial: 'Keeping the' }),
  );

  await sees('Keeping the');
  await sees('Steer or follow up...');
});

test('opens and closes a tool call by key and by click, but not by selecting its text', async () => {
  const { press, enter, click, drag, sees, gone } = await open({ messages: readCall });

  await sees('src/login.ts');
  await press('k', { ctrl: true });
  await enter();
  await sees('return redirect(next)');
  await enter();
  await gone('return redirect(next)');

  await click('cat');
  await sees('return redirect(next)');
  await drag('cat src');
  await click('cat');
  await gone('return redirect(next)');
});

test("colors a file and a code block in the app's code theme", async () => {
  const { click, seesIn } = await open(
    {
      messages: [
        {
          id: 'call',
          role: 'tool',
          text: '',
          toolName: 'read',
          toolCallId: 'one',
          toolPhase: 'call',
          toolArguments: JSON.stringify({ path: 'src/login.py' }),
        },
        {
          id: 'result',
          role: 'tool',
          text: 'go = 1',
          toolName: 'read',
          toolCallId: 'one',
          toolPhase: 'result',
        },
        { id: 'answered', role: 'assistant', text: 'Try:\n\n```ts\nup = 2\n```' },
      ],
    },
    {
      '/api/code/highlight': {
        language: 'python',
        theme: 'dark-plus',
        background: '#1e1e1e',
        colors: ['#d4d4d4', '#b5cea8'],
        lines: [
          [
            [5, 0],
            [1, 1],
          ],
        ],
      },
    },
  );

  await seesIn('#b5cea8', '2');
  await click('login.py');
  await seesIn('#b5cea8', '1');
});

test('opens the context from the status line, and closes it with a click outside', async () => {
  const { click, sees, gone, press } = await open();

  await click('12%');
  await sees('120K of 1M tokens');
  await click('Fix the login redirect');
  await gone('120K of 1M tokens');

  await click('12%');
  await sees('120K of 1M tokens');
  await press('q');
  await gone('120K of 1M tokens');
});

test('a limit in the status line opens the account limits, without the context', async () => {
  const observedAt = new Date().toISOString();
  const { agent } = conversationFixture();

  const seen = { observedAt, cacheAgeMs: 0, stale: false };

  const { click, sees, frame } = await open({
    agent: {
      ...agent,
      providerUsage: providerUsageSnapshot({
        ...seen,
        state: 'ready',
        providerId: 'anthropic',
        family: 'anthropic',
        label: 'Provider account limits',
        account: {
          ...seen,
          label: 'Anthropic',
          credentialSource: 'pi-oauth',
          status: 'success',
          limits: [
            {
              label: 'Weekly limit',
              kind: 'window',
              percentage: 62,
              percentageMeaning: 'used',
              resetLabel: null,
              resetAt: null,
              amount: { used: 31, limit: 50, unit: 'usd' },
            },
          ],
        },
      }),
    },
  });

  await click('62%');
  await sees('$31.00 of $50.00 used');
  expect(await frame()).not.toContain('120K of 1M tokens');
});

test('groups the models by provider and switches to the one clicked', async () => {
  const model = (provider: string, id: string, name: string) => ({
    provider,
    id,
    name,
    contextWindow: 400_000,
    thinkingLevels: ['low', 'high'],
  });

  const { click, sees, sent } = await open(
    {},
    {
      '/api/tickets/chat-1/models': {
        models: [
          model('anthropic', 'claude-opus-5-6', 'Claude Opus 5.6'),
          model('openai-codex', 'gpt-6-astra', 'GPT-6 Astra'),
        ],
        workspace: { path: null, branch: null },
      },
    },
  );

  await click('Claude Opus 5.6');
  await sees('openai-codex');
  await click('GPT-6 Astra');

  expect(await sent('settings')).toMatchObject({
    provider: 'openai-codex',
    modelId: 'gpt-6-astra',
  });
});

test('approves a waiting stage with ctrl+y, and never with enter', async () => {
  const { press, type, enter, sees, sent, wasSent } = await open({
    ticket: {
      ...chatTicket,
      kind: 'coding',
      status: 'approval',
      stage: 'implement',
      stages: [{ id: 'implement', name: 'Implement' }],
    },
  });

  await sees('Implement is ready to start');
  await enter();
  await type('Not yet');
  await enter();
  await sent('messages');
  expect(wasSent('approve')).toBe(false);

  await press('y', { ctrl: true });
  expect(await sent('approve')).toEqual({ stage: 'implement' });
});

const highlighted = (colors: string[], lines: number[][][]) => ({
  language: 'bash',
  theme: 'dark-plus',
  background: '#1e1e1e',
  colors,
  lines,
});

test('colors the command in a tool call, on its row and inside', async () => {
  const { click, sees, seesIn } = await open(
    { messages: readCall },
    {
      '/api/code/highlight': highlighted(
        ['#d4d4d4', '#dcdcaa'],
        [
          [
            [3, 1],
            [13, 0],
          ],
        ],
      ),
    },
  );

  await seesIn('#dcdcaa', 'cat');
  await click('src/login.ts');
  await sees('$ cat src/login.ts');
});

const linked = {
  '/api/link': {
    linked: true,
    self: 'https://here.example.test',
    master: 'https://here.example.test',
    members: [
      { url: 'https://here.example.test', name: 'Here' },
      { url: 'https://tower.example.test', name: 'Tower' },
    ],
    sync: { todos: false, calendar: false },
  },
};

test('hands a message to another Visor picked from the @ menu', async () => {
  const { type, enter, sees, gone, sent } = await open({}, linked);

  await type('@tow');
  await sees('Instances');
  await enter();
  await gone('Instances');
  await type('run the tests');
  await sees('@tower run the tests');
  await enter();

  expect(await sent('messages')).toMatchObject({
    content: '@tower run the tests',
    readMentions: true,
  });
});

test('attaches the file picked from the @ menu', async () => {
  const { type, enter, sees, gone, sent } = await open(
    { ticket: { ...chatTicket, workspace: '/work/app' } },
    { '/api/code/search': { mode: 'files', files: [{ path: 'src/login.ts' }], total: 1 } },
  );

  await type('read @login');
  await sees('src/login.ts');
  await enter();
  await gone('Files');
  await enter();

  expect(await sent('messages')).toMatchObject({
    content: 'read @src/login.ts',
    fileMentions: [{ folder: '/work/app', path: 'src/login.ts' }],
  });
});

test('the @ menu keeps its files until the next answer, and picks and sends nothing meanwhile', async () => {
  const { promise, resolve } = Promise.withResolvers<object>();
  const files = (path: string) => ({ mode: 'files', files: [{ path }], total: 1 });

  const { type, enter, click, sees, gone, wasSent } = await open(
    { ticket: { ...chatTicket, workspace: '/work/app' } },
    {
      '/api/code/search': () => promise,
      '/api/code/search?folder=%2Fwork%2Fapp&mode=files&q=log': files('src/login.ts'),
    },
  );

  await type('read @log');
  await sees('src/login.ts');
  await type('zz');
  await sees('read @logzz');
  await enter();
  await click('src/login.ts');
  await sees('src/login.ts');
  await sees('read @logzz');
  resolve(files('lib/logzz.ts'));
  await sees('lib/logzz.ts');
  await gone('src/login.ts');
  expect(wasSent('messages')).toBe(false);
});

test('parks a draft while another message goes, then brings it back', async () => {
  const { type, enter, press, sees, gone, sent } = await open();

  await type('for later');
  await press('s', { meta: true });
  await gone('for later');
  await sees('Bring back draft');
  await type('first this');
  await enter();
  expect(await sent('messages')).toMatchObject({ content: 'first this' });
  await sees('for later');
});

test('keeps every letter of a line typed faster than the screen draws', async () => {
  const { type, sent } = await open();

  await type('- eggs\nmilk\r');

  expect(await sent('messages')).toMatchObject({ content: '- eggs\n- milk' });
});

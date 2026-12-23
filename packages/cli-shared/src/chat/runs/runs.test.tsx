import { afterEach, expect, test } from 'bun:test';

import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { inVm } from '@visor/shared/vms/in-vm';
import type { Run, SplitLine } from '@visor/shared/workflow/orchestration';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow/workflow-config';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const SETTINGS = { '/api/settings': { settings: { workflow: DEFAULT_WORKFLOW } } };

const open = async (
  changes: Partial<ConversationSnapshot>,
  answers: Record<string, unknown> = {},
) => {
  chat = await openChat(
    conversationFixture({ ticket: { ...chatTicket, repository: '/work/site' }, ...changes }),
    { ...SETTINGS, ...answers },
  );

  return chat;
};

const toList = async ({ press }: Awaited<ReturnType<typeof open>>) => {
  await press('k', { ctrl: true });
  await press('j');
};

const LINES: [SplitLine, SplitLine] = [
  { id: 'api', title: 'Move the API', brief: 'Port the login routes.' },
  { id: 'web', title: 'Move the web app', brief: 'Use the new routes.' },
];

const proposing = (lines: SplitLine[] = LINES): Partial<ConversationSnapshot> => ({
  split: { mode: 'chat', proposal: { lines }, runs: [] },
});

const run = (changes: Partial<Run> & Pick<Run, 'key' | 'title'>): Run => ({
  line: changes.key,
  state: 'working',
  stage: 'Implement',
  ...changes,
});

const running = (runs: Run[], combinable: string[] = []): Partial<ConversationSnapshot> => ({
  split: { mode: 'chat', runs, combinable },
});

test('starts the proposed runs with ctrl+y', async () => {
  const { press, sees, sent } = await open(proposing());

  await sees('Start runs from this chat');
  await press('y', { ctrl: true });

  expect(await sent('split/start')).toEqual({ lines: LINES });
});

const TOWER = 'https://tower.example.test';

const LINKED = {
  linked: true,
  self: 'https://here.example.test',
  master: 'https://here.example.test',
  members: [
    { url: 'https://here.example.test', name: 'Here' },
    { url: TOWER, name: 'Tower' },
  ],
  sync: { todos: false, calendar: false },
};

const towerAnswers = (start: object) => ({
  instances: [{ url: TOWER, run: { status: "Doesn't answer", pickable: false }, start }],
});

test('holds the start while an instance is not ready and says why, until the part moves', async () => {
  const [api, web] = LINES;
  const asking = Promise.withResolvers<object>();

  const { press, sees, gone, click, sent, wasSent } = await open(
    proposing([{ ...api, instance: TOWER }, web]),
    { '/api/link': LINKED, '/api/link/repository': () => asking.promise },
  );

  await sees('Checking Tower');
  await gone('ctrl+y');
  asking.resolve(towerAnswers({ state: 'blocked', text: "Tower didn't answer." }));
  await sees('"Move the API" can\'t start yet. Tower didn\'t answer.');
  await press('y', { ctrl: true });
  await click('Its own workflow');
  await click('Runs on');
  await click('Here');
  await sees('ctrl+y');
  expect(wasSent('split/start')).toBe(false);
  await press('ESCAPE');
  await gone('Part 1 of 2');
  await press('y', { ctrl: true });
  expect(await sent('split/start')).toMatchObject({ lines: [{ id: 'api' }, { id: 'web' }] });
});

test('says a part clones its repository first, and still starts', async () => {
  const lines = LINES.map((line) => ({ ...line, instance: TOWER }));

  const { press, sees, sent } = await open(proposing(lines), {
    '/api/link': LINKED,
    '/api/link/repository': towerAnswers({ state: 'clones', text: 'Tower clones it first.' }),
  });

  await sees('Tower clones it first.');
  await press('y', { ctrl: true });
  expect(await sent('split/start')).toEqual({ lines });
});

test('starts with the edit still being saved, not the parts first proposed', async () => {
  const driver = await open(proposing());
  const { press, sees, gone, sent } = driver;

  await sees('Move the web app');
  await toList(driver);
  await press('j');
  await press('x');
  await gone('Move the web app');
  await press('y', { ctrl: true });

  expect(await sent('split/start')).toEqual({ lines: LINES.slice(0, 1) });
});

test('writes a new part in the message box, its first line the title', async () => {
  const { click, type, enter, sees, sent } = await open(proposing());

  await click('Add a part');
  await sees('New part');
  await type('Write the docs');
  await enter();
  await sees('Say what this part does.');
  await type(' for signing in\nCover the token');
  await sees('Write the docs for signing in');
  await enter();

  expect(await sent('split')).toMatchObject({
    lines: [{}, {}, { title: 'Write the docs for signing in', brief: 'Cover the token' }],
  });
});

test('keeps a change that would not save, and starts with it', async () => {
  const driver = await open(proposing());
  const { press, sees, gone, sent, refuse } = driver;

  refuse('split', 'The chat is busy.');
  await sees('Move the web app');
  await toList(driver);
  await press('j');
  await press('x');
  await sees('Not saved. The chat is busy.');
  await gone('Move the web app');
  await press('y', { ctrl: true });

  expect(await sent('split/start')).toEqual({ lines: LINES.slice(0, 1) });
});

test('never saves an edit of a part that is gone, or starts while one is written', async () => {
  const { click, type, enter, press, sees, show, wasSent } = await open(proposing());

  await click('Move the API');
  await sees('Part 1 of 2');
  await press('e');
  await sees('Port the login routes.');
  await type(' And the tests.');
  await press('y', { ctrl: true });
  show(
    conversationFixture(
      proposing([{ id: 'docs', title: 'Write the docs', brief: 'Cover the token.' }]),
    ),
  );
  await sees('This is no longer proposed');
  await enter();
  await sees('And the tests.');

  expect(wasSent('split')).toBe(false);
  expect(wasSent('split/start')).toBe(false);
});

test('an open part whose proposal is replaced leaves the keys working', async () => {
  const { click, type, enter, sees, sent, show } = await open(proposing());

  await click('Move the API');
  await sees('Part 1 of 2');
  show(conversationFixture({ ticket: { ...chatTicket, repository: '/work/site' } }));
  await sees('Reply to Visor...');
  await type(' ');
  await type('Carry on');
  await enter();

  expect(await sent('messages')).toMatchObject({ content: 'Carry on' });
});

test('changes where a part stops from its editor', async () => {
  const { click, enter, press, sees, sent } = await open(proposing());

  await click('Move the API');
  await sees('Part 1 of 2');
  await press('j');
  await press('j');
  await press('j');
  await enter();
  await sees('Research');
  await click('Research');

  expect(await sent('split')).toMatchObject({ lines: [{ id: 'api', stopsAfter: 'research' }, {}] });
  await sees('Part 1 of 2');
});

test('carries a run on to the stage picked', async () => {
  const driver = await open(
    running([
      run({
        key: 'run-1',
        title: 'Move the API',
        state: 'handed-back',
        stopsAfter: 'validate',
        carryOn: [
          { id: 'review', name: 'Review' },
          { id: 'publish', name: 'Publish' },
        ],
      }),
    ]),
  );

  const { press, enter, sees, sent } = driver;

  await sees('Move the API');
  await toList(driver);
  await press('c');
  await sees('Carry on to');
  await enter();

  expect(await sent('runs/run-1/carry-on')).toEqual({ stage: 'publish' });
});

test('combines only the runs left ticked, in order', async () => {
  const handedBack = ['one', 'two', 'three'].map((key) =>
    run({
      key,
      title: `Part ${key}`,
      state: 'handed-back',
      stopsAfter: 'validate',
      branch: `part-${key}`,
      carryOn: [{ id: 'publish', name: 'Publish' }],
    }),
  );

  const driver = await open(running(handedBack, ['one', 'two', 'three']));
  const { click, press, sees, sent } = driver;

  await sees('Part three');
  await toList(driver);
  await press('b');
  await sees('Combine into one stack');
  await click('part-two');
  await click('Combine, and stop');

  expect(await sent('split/combine')).toEqual({ runs: ['one', 'three'] });
});

test('says a run on another Visor opens there, and stops only live runs', async () => {
  const { click, press, sees, sent, wasSent, posted, opened } = await open(
    running([
      run({
        key: 'far',
        title: 'Move the API',
        instance: { url: 'https://studio.test', name: 'Studio' },
      }),
      run({ key: 'done', title: 'Move the web app', state: 'stopped' }),
    ]),
    { '/api/link/sign-in': { url: 'https://studio.test/sign-in?claim=fixture' } },
  );

  await click('Move the API');

  expect(await posted('/api/link/sign-in')).toEqual({
    url: 'https://studio.test',
    next: '/work/far',
  });

  await sees('Opened on Studio, in your browser.');
  await opened('https://studio.test/sign-in?claim=fixture');
  await press('j');
  await press('x');
  await press('k');
  await press('x');

  expect(await sent('runs/far/stop')).toBeDefined();
  expect(wasSent('runs/done/stop')).toBe(false);
});

test('a run that reported back opens from the conversation, or carries on', async () => {
  const back = run({
    key: 'run-1',
    title: 'Move the API',
    state: 'handed-back',
    stopsAfter: 'validate',
    carryOn: [{ id: 'publish', name: 'Publish' }],
  });

  const { press, enter, click, sees, sent, show } = await open({
    ...running([back]),
    messages: [
      {
        id: 'report',
        role: 'user',
        source: 'agent',
        agent: 'Move the API',
        text: 'The login routes are ported.',
        run: { key: 'run-1', title: 'Move the API', state: 'handed-back' },
      },
    ],
  });

  await sees('The login routes are ported.');
  await press('k', { ctrl: true });
  await sees('to a later stage');
  await enter();
  await sees('Carry on to');
  await enter();
  expect(await sent('runs/run-1/carry-on')).toEqual({ stage: 'publish' });

  show(
    conversationFixture({
      ticket: {
        ...chatTicket,
        key: 'run-1',
        summary: 'Move the API',
        runOf: { key: chatTicket.key, summary: chatTicket.summary },
      },
    }),
  );
  await click('Open this run');
  await click('← Fix the login redirect');
  await sees('The login routes are ported.');
});

test('the @ menu reuses the settings and instances a proposed split already read', async () => {
  const reads: string[] = [];

  const reading = (what: string, answer: object) => () => {
    reads.push(what);

    return answer;
  };

  const { sees, type } = await open(proposing(), {
    '/api/settings': reading('settings', SETTINGS['/api/settings']),
    '/api/link': reading('link', LINKED),
  });

  await sees('Move the API');
  await type('@tow');
  await sees('Tower');
  expect(reads.toSorted()).toEqual(['link', 'settings']);
});

const SHOP = { url: '/in-vm/work/shop', name: 'shop VM' };

test('a run in this computer’s own VM opens here, and one can move there with nothing linked', async () => {
  const { click, press, sees, sent, wasSent } = await open(
    running([
      run({
        key: 'near',
        title: 'Move the API',
        instance: { url: '/in-vm/work/site', name: 'site VM', key: 'chat-in-site' },
      }),
      run({ key: 'here', title: 'Move the web app' }),
    ]),
    { '/api/link': { linked: false, vms: [SHOP] } },
  );

  await sees('Move the web app');
  await toList(chat!);
  await press('j');
  await press('m');
  await sees('Move to another Visor');
  await click('shop VM');
  expect(await sent('runs/here/move')).toEqual({ instance: SHOP.url });
  await click('Move the API');
  expect(wasSent('/api/link/sign-in')).toBe(false);
});

const VM_CHAT = { ...chatTicket, repository: '/work/site', workspace: inVm('/work/site') };

test('a chat in a VM offers no linked Visor for its runs or in the @ menu', async () => {
  const { click, sees, gone, type, press } = await open(
    { ...proposing(), ticket: VM_CHAT },
    { '/api/link': LINKED },
  );

  await click('Move the API');
  await sees('Stops after');
  await gone('Runs on');
  await press('ESCAPE');
  await press('i');
  await type('@');
  await sees('New subagent');
  await gone('Tower');
});

test("a chat in a VM can't move its runs", async () => {
  const live = running([run({ key: 'run-1', title: 'Move the API' })]);
  const { sees, gone } = await open({ ...live, ticket: VM_CHAT }, { '/api/link': LINKED });

  await sees('Move the API');
  await toList(chat!);
  await sees('Stop');
  await gone('m Move');
});

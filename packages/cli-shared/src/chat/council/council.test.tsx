import { afterEach, expect, test } from 'bun:test';

import type { CouncilLineup, CouncilMember, CouncilRun } from '@visor/shared/agents/council';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';

import { openChat } from '../app/chat-driver.fixture';
import { chatTicket, conversationFixture } from '../backend/conversation.fixture';

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (changes: Partial<ConversationSnapshot>, answers?: Record<string, unknown>) => {
  chat = await openChat(conversationFixture(changes), {
    '/api/tickets/chat-1/agent-definitions': [
      { name: 'tester', description: 'Runs the tests.', source: 'global' },
    ],
    ...answers,
  });

  return chat;
};

const toList = async ({ press }: Awaited<ReturnType<typeof open>>, down = 0) => {
  await press('k', { ctrl: true });

  for (let at = 0; at <= down; at += 1) await press('j');
};

const LINEUP: CouncilLineup = {
  mode: 'review',
  workers: [
    { id: 'w1', count: 1 },
    { id: 'w2', count: 1, focus: 'What a bad next can do' },
  ],
  reviewers: [{ id: 'r1', count: 1 }],
  digest: true,
};

const proposing = (
  problems: { slot: string; problem: string }[] = [],
  notes?: { slot?: string; note: string }[],
) => ({
  council: {
    proposal: {
      id: 'one',
      council: 'review',
      path: '/councils/review.md',
      request: 'Check the fix',
      lineup: LINEUP,
      problems,
      ...(notes ? { notes } : {}),
    },
    runs: [],
  },
});

const member = (changes: Partial<CouncilMember> & Pick<CouncilMember, 'role'>): CouncilMember => ({
  number: 1,
  slot: 'w1',
  state: 'done',
  ...changes,
});

const council = (changes: Partial<CouncilRun>): Partial<ConversationSnapshot> => ({
  ticket: { ...chatTicket, branch: 'login-fix' },
  council: {
    runs: [
      {
        id: 'run',
        council: 'review',
        request: 'Check the fix',
        mode: 'review',
        phase: 'workers',
        members: [member({ role: 'worker' }), member({ role: 'reviewer', slot: 'r1' })],
        reviews: [],
        startedAt: 0,
        ...changes,
      },
    ],
  },
});

test('starts the council with the line-up as it was changed', async () => {
  const driver = await open(proposing());
  const { press, sees, gone, sent } = driver;

  await sees('Start 2 workers');
  await toList(driver, 2);
  await press('x');
  await gone('What a bad next can do');
  await press('y', { ctrl: true });

  expect(await sent('council/start')).toEqual({
    id: 'one',
    request: 'Check the fix',
    lineup: { ...LINEUP, workers: [{ id: 'w1', count: 1 }] },
  });
});

test('says why a council cannot start instead of starting it', async () => {
  const { press, sees, wasSent } = await open(
    proposing([{ slot: 'w2', problem: 'There is no agent called ghost.' }]),
  );

  await sees('Start 2 workers');
  await press('y', { ctrl: true });
  await sees('Worker 2: There is no agent');

  expect(wasSent('council/start')).toBe(false);
});

test('says what differs in a VM, and starts all the same', async () => {
  const { press, resize, sees, sent } = await open(
    proposing(
      [],
      [
        { note: 'Reviewer left out' },
        { note: 'Reviewer left out' },
        { slot: 'w2', note: 'Gemini in its place' },
      ],
    ),
  );

  await sees('Reviewer left out. Reviewer left out.');
  await resize(100, 28);
  await sees('Reviewer left out. Reviewer left out.');
  await sees('Gemini in its place');
  await press('y', { ctrl: true });

  expect(await sent('council/start')).toMatchObject({ id: 'one' });
});

test('picks an agent for a worker, and clears its focus', async () => {
  const { click, enter, press, sees, gone, sent } = await open(proposing());

  await click('What a bad next can do');
  await sees('Copies');
  await enter();
  await click('tester');

  expect(await sent('council')).toMatchObject({
    lineup: { workers: [{}, { id: 'w2', agent: 'tester', focus: 'What a bad next can do' }] },
  });

  await click('Focus');
  await sees('Focus for Worker 2');
  await press('u', { ctrl: true });
  await enter();
  await gone('What a bad next can do');
  await gone('Focus for Worker 2');
});

test('opens a member that has started, and writing goes back to the chat', async () => {
  const driver = await open({
    ...council({ members: [member({ role: 'worker', agent: 'a1', agentName: 'tester' })] }),
    agents: [
      {
        id: 'a1',
        role: 'reviewer',
        assignment: 'Check the fix',
        council: 'run',
        agentName: 'tester',
        status: 'running',
        statusLabel: 'Working',
      },
    ],
  });

  const { press, enter, sees, gone, type } = driver;

  await sees('Council: review');
  await toList(driver);
  await enter();
  await sees('Worker 1, tester');
  await gone('Reply to Visor...');
  await press('i');
  await type('Thanks');
  await sees('Thanks');
  await gone('Worker 1, tester');
});

test('applies the worker picked, and shows why the last pick did not land', async () => {
  const { click, press, sees, sent } = await open(
    council({
      mode: 'changes',
      phase: 'decide',
      decision: { choice: 'plan', state: 'failed', error: 'The branch moved.' },
      members: [
        member({ role: 'worker', diff: { added: 41, removed: 12, files: 3 } }),
        member({ role: 'worker', number: 2, slot: 'w2' }),
      ],
    }),
  );

  await sees('Pick what lands on login-fix');
  await sees('The branch moved.');
  await click('Worker 1 as it is');
  await sees('Apply Worker 1');
  await press('y', { ctrl: true });

  expect(await sent('council/runs/run/apply')).toEqual({ choice: 'worker', worker: 1 });
});

test('starts the next council on its plan, whatever was picked for the last one', async () => {
  const deciding = (id: string) =>
    council({
      id,
      mode: 'changes',
      phase: 'decide',
      members: [member({ role: 'worker', diff: { added: 41, removed: 12, files: 3 } })],
    });

  const { click, press, sees, sent, show } = await open(deciding('one'));

  await click('Worker 1 as it is');
  await sees('Apply Worker 1');
  show(conversationFixture(deciding('two')));
  await sees('Apply the plan');
  await press('y', { ctrl: true });

  expect(await sent('council/runs/two/apply')).toEqual({ choice: 'plan' });
});

const REPORT = [
  'One path still loops.',
  '',
  '- [ ] **Critical** `src/session.ts:44` Refreshing still redirects. (Source: Worker 1)',
  '- [ ] **Minor** `src/login.test.ts:30` No test covers it. (Source: Worker 2)',
].join('\n');

test('writes the ticked findings into the message box, or all of them when none is', async () => {
  const { press, enter, sees, gone } = await open({
    ...council({ phase: 'done', reviews: [{ number: 1, text: REPORT }] }),
    messages: [
      {
        id: 'report',
        role: 'user',
        source: 'agent',
        text: REPORT,
        council: { run: 'run', name: 'review' },
      },
    ],
  });

  await sees('Fix all 2 findings');
  await press('k', { ctrl: true });
  await press('k');
  await press('k');
  await enter();
  await sees('Fix 1 finding');
  await press('f');
  await sees('Fix these findings from the review council:');
  await sees('**Critical**');
  await gone('- **Minor**');
});

test('a report says what a VM changed, which its reviews leave out', async () => {
  const notes = ['Reviewer left out.', 'Worker 1 and Worker 2: Gemini in its place.'];

  const { sees } = await open({
    ...council({ phase: 'done', reviews: [{ number: 1, text: REPORT }], notes }),
    messages: [
      {
        id: 'report',
        role: 'user',
        source: 'agent',
        text: REPORT,
        council: { run: 'run', name: 'review' },
      },
    ],
  });

  await sees('This council ran in a VM');

  for (const note of notes) await sees(note);
});

test('a council that makes changes shows its review without a fix, since nothing has landed', async () => {
  const { gone, sees } = await open({
    ...council({
      mode: 'changes',
      phase: 'decide',
      members: [member({ role: 'worker' })],
      reviews: [{ number: 1, text: REPORT }],
    }),
    messages: [
      {
        id: 'report',
        role: 'user',
        source: 'agent',
        text: REPORT,
        council: { run: 'run', name: 'review' },
      },
    ],
  });

  await sees('Refreshing still redirects.');
  await gone('Fix all 2 findings');
});

test('ctrl+y does what the hints say for the row with the cursor, with two lists waiting', async () => {
  const { click, press, sees, sent, wasSent } = await open({
    ...council({
      mode: 'changes',
      phase: 'decide',
      members: [member({ role: 'worker', diff: { added: 41, removed: 12, files: 3 } })],
    }),
    split: {
      mode: 'chat',
      proposal: { lines: [{ id: 'api', title: 'Move the API', brief: 'Port it.' }] },
      runs: [],
    },
  });

  await sees('ctrl+y    Start 1 run');
  await click('Worker 1 as it is');
  await sees('ctrl+y    Apply Worker 1');
  await sees('ctrl+y Apply');
  await press('y', { ctrl: true });

  expect(await sent('council/runs/run/apply')).toEqual({ choice: 'worker', worker: 1 });
  expect(wasSent('split/start')).toBe(false);
});

const PORT = { id: 'api', title: 'Move the API', brief: 'Port it.' };

test('ctrl+y for a pick that just left does not start the split above it', async () => {
  const split = {
    mode: 'chat',
    proposal: { lines: [PORT] },
    runs: [],
  } satisfies ConversationSnapshot['split'];

  const { click, enter, frame, gone, press, sees, show, wasSent } = await open({
    ...council({ mode: 'changes', phase: 'decide', members: [member({ role: 'worker' })] }),
    split,
  });

  await click('Leaves your branch alone');
  await sees('ctrl+y Apply');
  show(conversationFixture({ split }));
  await gone('Leaves your branch alone');
  expect(await frame()).not.toContain('ctrl+y');
  await press('y', { ctrl: true });
  await enter();
  await sees('ctrl+y Start');
  expect(wasSent('split/start')).toBe(false);
});

test('ctrl+y on a split that has to wait says why, and leaves the council below alone', async () => {
  const tower = 'https://tower.example.test';
  const here = 'https://here.example.test';

  const { press, until, sees, wasSent } = await open(
    {
      ...council({ mode: 'changes', phase: 'decide', members: [member({ role: 'worker' })] }),
      split: {
        mode: 'chat',
        proposal: { lines: [{ ...PORT, project: '/work/site', instance: tower }] },
        runs: [],
      },
    },
    {
      '/api/link': {
        linked: true,
        self: here,
        master: here,
        members: [
          { url: here, name: 'Here' },
          { url: tower, name: 'Tower' },
        ],
        sync: { todos: false, calendar: false },
      },
      '/api/link/repository': {
        instances: [
          {
            url: tower,
            run: { status: "Doesn't answer", pickable: false },
            start: { state: 'blocked', text: "Tower didn't answer." },
          },
        ],
      },
    },
  );

  await sees('Apply the plan');
  await sees("can't start yet");
  await press('y', { ctrl: true });
  await until((frame) => frame.split("can't start yet").length === 3);
  expect(wasSent('council/runs/run/apply')).toBe(false);
});

test('ctrl+y on a pick that is still landing starts nothing else', async () => {
  const { click, press, sees, wasSent } = await open({
    ...council({
      mode: 'changes',
      phase: 'decide',
      decision: { choice: 'plan', state: 'running' },
      members: [member({ role: 'worker' })],
    }),
    split: { mode: 'chat', proposal: { lines: [PORT] }, runs: [] },
  });

  await click('Leaves your branch alone');
  await press('y', { ctrl: true });
  await sees('Still applying the last pick.');
  expect(wasSent('split/start')).toBe(false);
});

test('the cursor stays on Apply once it has a seat of its own', async () => {
  const { council: proposed } = proposing();

  const { click, gone, press, sees } = await open({
    council: {
      ...proposed,
      proposal: { ...proposed.proposal, lineup: { ...LINEUP, mode: 'changes' } },
    },
  });

  await click('A general helper carries out the plan');
  await sees('Default model');
  await press('ESCAPE');
  await gone('A general helper carries out the plan');
  await sees('x Remove');
});

test("a reviewer's row adds another reviewer, by key and by click", async () => {
  const driver = await open(proposing());

  await driver.sees('Start 2 workers');
  await toList(driver, 3);
  await driver.click('a Add a reviewer');

  expect(await driver.sent('council')).toMatchObject({
    lineup: { workers: [{}, {}], reviewers: [{}, {}] },
  });
});

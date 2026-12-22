import { afterEach, expect, test } from 'bun:test';

import { GIT_ROUTES } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { gitChat } from '../git/git-chat.fixture';

const ACTION = GIT_ROUTES.action.path;
const PREVIEW = GIT_ROUTES.preview.path;
const GRAPH = `${GIT_ROUTES.graph.path}?key=chat-1&scope=branch&others=hide`;

const { branch, forkPoint } = fixtures.status;
const commit = (short: string) => fixtures.graph.rows.find((row) => row.short === short)?.id;

const RESET = {
  summary: 'Reset to 53e65e9',
  lost: ['1 commit leaves the branch, and Undo brings it back.'],
  details: [],
  undoable: true,
  confirm: 'reset-token',
  alternatives: [],
};

const { open, close } = gitChat();

afterEach(close);

const openHistory = async (answers: Record<string, unknown> = {}) => {
  const chat = await open(answers);

  await chat.click('History');
  await chat.sees('53e65e9');

  return chat;
};

test('a right-click on a commit resets to it, after saying what that loses', async () => {
  const { rightClick, click, sees, enter, gone, press, posted } = await openHistory({
    [PREVIEW]: RESET,
  });

  await rightClick('53e65e9');
  await sees('Commit 53e65e9');
  await sees(`Reset ${branch} to here`);
  await click('Hard, dropping changes');
  expect(await posted(PREVIEW)).toEqual({ kind: 'reset', to: commit('53e65e9'), mode: 'hard' });
  await sees('It would lose');
  await enter();
  await gone('It would lose');

  await press('r');
  await click('Hard, dropping changes');
  await sees('It would lose');
  await click('Reset   ');
  expect(await posted(ACTION)).toEqual({
    action: { kind: 'reset', to: commit('53e65e9'), mode: 'hard' },
    confirm: 'reset-token',
    override: false,
  });
});

test("another branch's commit can be cherry-picked, and the branch's own can't", async () => {
  const { press, rightClick, sees, gone, frame } = await openHistory();

  await press('r');
  await sees(`Cherry-pick onto ${branch}`);
  expect(await frame()).not.toContain('Reorder');
  await press('q');
  await gone('Cherry-pick');
  await rightClick('53e65e9');
  await sees('Move up past 81458c8');
  expect(await frame()).not.toContain('Cherry-pick');
});

test("the branch's own commits move past and join each other", async () => {
  const { rightClick, click, sees, posted } = await openHistory({ [PREVIEW]: RESET });

  await rightClick('81458c8');
  await sees('Join into 53e65e9');
  await click('Squash, keeping both messages');
  expect(await posted(PREVIEW)).toEqual({
    kind: 'rewrite',
    base: forkPoint,
    steps: [
      { commit: commit('53e65e9'), step: 'pick' },
      { commit: commit('81458c8'), step: 'squash' },
    ],
  });
});

test('names a new branch at a commit, and offers what a branch on it takes', async () => {
  const { rightClick, click, type, sees, gone, enter, posted, postedAll } = await openHistory({
    [PREVIEW]: {
      summary: 'Create try-again',
      lost: [],
      details: [],
      undoable: true,
      alternatives: [],
    },
  });

  await rightClick('64fc199');
  await click('Create branch here...');
  await sees('New branch at 64fc199');
  await type('try-again');
  await sees('Create try-again');
  await enter();
  expect(await posted(PREVIEW)).toEqual({
    kind: 'branch-create',
    name: 'try-again',
    at: '64fc199',
  });
  await gone('Checking what it would do...');
  await click('Cancel');
  await gone('Cancel');

  await rightClick('64fc199');
  await sees('On this commit');
  await click('main   ');
  await sees('Fast-forward main');
  await click('Delete branch');
  expect((await postedAll(PREVIEW, 2)).at(-1)).toEqual({ kind: 'branch-delete', name: 'main' });
});

test('asks Visor about a commit, and compares one with the working tree', async () => {
  const { press, click, sees, posted } = await openHistory({
    '/api/tickets/chat-1/diff': fixtures.compare.answer,
  });

  await press('r');
  await click('Ask Visor about this commit');
  expect(await posted(GIT_ROUTES.ask.path)).toEqual({
    intent: 'explain',
    commit: commit('976e30f'),
  });
  await press('r');
  await click('Compare with working tree');
  await sees('Against 976e30f');
});

test('reads more commits at the end of the list', async () => {
  const [last] = fixtures.graph.rows.slice(-1);

  const { press, sees } = await openHistory({
    [GRAPH]: { ...fixtures.graph, cursor: 'next' },
    [`${GRAPH}&cursor=next`]: {
      ...fixtures.graph,
      rows: [{ ...last, id: 'f'.repeat(40), short: 'fffffff', subject: 'The first commit' }],
    },
  });

  await press('G', { shift: true });
  await sees('fffffff');
});

test('starts the list over when the history moved since its first page', async () => {
  const [first] = fixtures.graph.rows;

  const pages = [
    { ...fixtures.graph, cursor: 'old' },
    {
      ...fixtures.graph,
      rows: [{ ...first, id: 'f'.repeat(40), short: 'fffffff' }, ...fixtures.graph.rows],
    },
  ];

  const { press, sees } = await openHistory({
    [GRAPH]: () => pages.shift(),
    [`${GRAPH}&cursor=old`]: () =>
      Response.json({ error: 'The history moved since this page.' }, { status: 409 }),
  });

  await press('G', { shift: true });
  await sees('fffffff');
});

test('finds a commit by searching all of history, and opens it', async () => {
  const search = `${GRAPH}&focus=${branch}&query=saved`;

  const { press, type, sees, gone, enter } = await openHistory({
    [search]: {
      ...fixtures.graph,
      search: { total: 1, matches: [{ id: commit('88f4470'), row: 6 }] },
    },
    [GIT_ROUTES.commit.path]: { ...fixtures.commit, body: 'Carts outlive a reset now.' },
    [GIT_ROUTES.commitFile.path]: fixtures.file,
  });

  await press('/');
  await sees('Find a commit');
  await type('saved');
  await gone('d1e08cb  ');
  await sees('88f4470');
  await enter();
  await sees('Carts outlive a reset now.');
  await sees('Parent 80e30aa');
});

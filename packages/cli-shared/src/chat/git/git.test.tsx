import { afterEach, expect, test } from 'bun:test';

import { GIT_ROUTES } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { conversationFixture } from '../backend/conversation.fixture';
import { gitChat } from './git-chat.fixture';

const ACTION = GIT_ROUTES.action.path;
const PREVIEW = GIT_ROUTES.preview.path;

const GRAPH = `${GIT_ROUTES.graph.path}?key=chat-1&scope=branch&others=hide&focus=${fixtures.status.branch}`;

const DISCARD = {
  summary: 'Discard index.html',
  lost: ['Unstaged changes to index.html'],
  details: [],
  undoable: false,
  confirm: 'discard-token',
  alternatives: [],
};

const PUSH = {
  summary: `Push ${fixtures.status.branch} to origin: 1 commit goes up`,
  lost: [],
  details: ['81458c8 Greet test subjects by name'],
  undoable: false,
  alternatives: [],
};

const { open, close } = gitChat();

afterEach(close);

const staging = (kind: 'stage' | 'unstage', ...paths: string[]) => ({
  action: { kind, selection: { paths } },
  override: false,
});

test('stages the chosen file by key, unstages one by click, and stages all at once', async () => {
  const { press, click, sees, postedAll } = await open();

  await sees('↑1 ↓1');
  await sees('Unstaged 2');
  await press('j');
  await sees('s Stage');
  await press('s');
  await postedAll(ACTION, 1);
  await click('✓ banner.ts');
  await postedAll(ACTION, 2);
  await click('Stage all');

  expect(await postedAll(ACTION, 3)).toEqual([
    staging('stage', 'index.html'),
    staging('unstage', 'src/banner.ts'),
    staging('stage', 'index.html', 'notes.md'),
  ]);
});

test('a discard says what it loses, starts on Cancel, and sends the token once chosen', async () => {
  const { press, enter, click, sees, gone, postedAll } = await open({
    [PREVIEW]: DISCARD,
    '/api/tickets/chat-1/diff': fixtures.compare.answer,
  });

  await press('j');
  await sees('x Discard');
  await press('x');
  await sees('Unstaged changes to index.html');
  await sees("This can't be undone.");
  await enter();
  await gone('It would lose');
  await press('s');
  await postedAll(ACTION, 1);

  await click('index.html');
  await sees('← index.html');
  await press('q');
  await press('x');
  await sees('It would lose');
  await click('Discard changes  ');

  expect(await postedAll(ACTION, 2)).toEqual([
    staging('stage', 'index.html'),
    {
      action: { kind: 'discard', selection: { paths: ['index.html'] } },
      confirm: 'discard-token',
      override: false,
    },
  ]);
});

test('a push shows what goes up, starts on Cancel, and sends it once confirmed', async () => {
  const { press, enter, click, sees, gone, postedAll } = await open({ [PREVIEW]: PUSH });

  await press('P', { shift: true });
  await sees('81458c8 Greet test subjects by name');
  await enter();
  await gone('81458c8 Greet');
  await press('P', { shift: true });
  await sees('81458c8 Greet test subjects by name');
  await click('Push    ');
  expect(await postedAll(ACTION, 1)).toEqual([
    {
      action: { kind: 'push', branch: fixtures.status.branch, remote: 'origin', force: false },
      override: false,
    },
  ]);
});

test('a new file is only discarded once chosen, though Git loses nothing it knew', async () => {
  let answer = (_preview: object) => {};

  const preview = {
    summary: 'Discard notes.md',
    lost: [],
    details: ['notes.md is moved to the Trash'],
    undoable: false,
    alternatives: [],
  };

  const { press, enter, sees, gone, postedAll } = await open({
    [PREVIEW]: () =>
      new Promise((resolve) => {
        answer = resolve;
      }),
  });

  await press('j');
  await press('j');
  await press('x');
  await sees('Checking what it would do...');
  await postedAll(PREVIEW, 1);
  answer(preview);
  await sees('moved to the Trash');
  await enter();
  await gone('moved to the Trash');
  await press('s');

  expect(await postedAll(ACTION, 1)).toEqual([staging('stage', 'notes.md')]);
});

test('a pull whose branches diverged offers a rebase, which is previewed in turn', async () => {
  const { press, click, sees, postedAll } = await open({ [PREVIEW]: fixtures.previews.pull });

  await press('p');
  await sees('both moved on: 1 commit here');
  await click('Rebase onto upstream');
  expect(await postedAll(PREVIEW, 2)).toEqual([
    { kind: 'pull' },
    { kind: 'rebase', onto: fixtures.status.upstream.name },
  ]);
});

test('a checkout that moved on offers a retry, which previews it again', async () => {
  const { press, click, sees, posted, postedAll } = await open({
    [PREVIEW]: PUSH,
    [ACTION]: {
      outcome: 'refused',
      reason: 'changed',
      message: 'The checkout changed since the preview. Preview it again.',
    },
  });

  await press('P', { shift: true });
  await sees('81458c8 Greet test subjects by name');
  await click('Push    ');
  await posted(ACTION);
  await sees('The checkout changed since the preview.');
  await click('Retry');
  await sees('81458c8 Greet test subjects by name');
  expect(await postedAll(PREVIEW, 2)).toHaveLength(2);
});

test('an action that needs a preview first shows it', async () => {
  const { press, sees, postedAll } = await open({
    [PREVIEW]: DISCARD,
    [ACTION]: { outcome: 'refused', reason: 'confirm', message: 'Preview it first: index.html.' },
  });

  await press('s');
  await sees('Unstaged changes to index.html');
  expect(await postedAll(PREVIEW, 1)).toEqual([staging('unstage', 'src/banner.ts').action]);
});

test('keeps the message a hook refused, and shows what the hook said', async () => {
  const { press, enter, type, click, sees, gone, posted } = await open({
    [ACTION]: { ...fixtures.results.failed, output: 'Lint found 2 problems\nMissing semicolon' },
  });

  await click('c Commit');
  await sees('Commit 1 staged file');
  await type('Add the banner');
  await sees('Add the banner');
  await enter();
  expect(await posted(ACTION)).toEqual({
    action: { kind: 'commit', message: 'Add the banner' },
    override: false,
  });
  await sees('Missing semicolon');
  await enter();
  await gone('Missing semicolon');
  await sees('Add the banner');

  await press('c', { ctrl: true });
  await sees('Reply to Visor...');
  await press('c');
  await sees('Add the banner');
});

test('commits the message it generated, clears it, and undoes the commit', async () => {
  const { press, enter, sees, posted } = await open({
    [GIT_ROUTES.commitMessage.path]: { message: 'Greet people by name', truncated: false },
    [ACTION]: fixtures.results.done,
    [GIT_ROUTES.undo.path]: { outcome: 'done', message: 'Undid it.' },
  });

  await sees('c Commit');
  await press('c');
  await sees('Commit 1 staged file');
  await press('o', { ctrl: true });
  await sees('Greet people by name');
  await sees('ctrl+o Generate');
  await enter();
  expect(await posted(ACTION)).toMatchObject({ action: { message: 'Greet people by name' } });
  await sees('Reply to Visor...');

  await press('u');
  expect(await posted(GIT_ROUTES.undo.path)).toEqual({ id: 'undo-id', override: false });
  await press('c');
  await sees('Commit message');
});

test('says when Visor is working in the checkout, and runs anyway only when told to', async () => {
  const { press, enter, click, sees, gone, postedAll } = await open(
    { [ACTION]: fixtures.results.refused },
    { agents: ['TEST-431'] },
  );

  await sees('A commit now can');
  await press('s');
  await sees('so this waits until it');
  await enter();
  await gone('so this waits until it');
  await press('a');
  await sees('Run anyway');
  await click('Run anyway');

  expect(await postedAll(ACTION, 3)).toEqual([
    staging('unstage', 'src/banner.ts'),
    staging('unstage', 'src/banner.ts'),
    { ...staging('unstage', 'src/banner.ts'), override: true },
  ]);
});

test('a rebase stopped on conflicts can be handed to Visor or aborted, but not continued', async () => {
  const { press, sees, posted, frame } = await open(
    {
      [PREVIEW]: {
        ...DISCARD,
        summary: 'Abort the rebase',
        lost: ['Any conflicts resolved so far'],
      },
    },
    GIT_ROUTES.status.answer.parse(fixtures.stoppedStatus),
  );

  await sees('stopped on 1');
  await sees('s Mark resolved');
  expect(await frame()).not.toContain('Continue');
  expect(await frame()).not.toContain('c Commit');
  await press('V', { shift: true });
  expect(await posted(GIT_ROUTES.ask.path)).toEqual({ intent: 'resolve' });
  await press('A', { shift: true });
  expect(await posted(PREVIEW)).toEqual({ kind: 'abort' });
  await sees('Any conflicts resolved');
});

test('a rebase with its conflicts resolved continues', async () => {
  const { click, posted } = await open(
    {},
    { operation: { kind: 'rebase', onto: 'main', conflicts: [] } },
  );

  await click('C Continue');
  expect(await posted(ACTION)).toEqual({ action: { kind: 'continue' }, override: false });
});

test('compares against main or a commit, where nothing can be staged', async () => {
  const { press, click, searchFor, enter, sees, gone, frame } = await open({
    [`${GRAPH}&query=81458c8`]: {
      ...fixtures.graph,
      search: { total: 1, matches: [{ id: fixtures.status.head, row: 3 }] },
    },
    '/api/tickets/chat-1/diff?scope=branch': fixtures.compare.answer,
    '/api/tickets/chat-1/diff?scope=commit%3A81458c876d2f68388097650e47fcf4f15fa402c5': {
      available: false,
      scope: 'commit',
      reason: 'That commit is gone.',
    },
  });

  await press('v');
  await click('Against main');
  await sees('+1 −1');
  await sees('notes.md');
  expect(await frame()).not.toContain('Stage');

  await press('v');
  await click('Against a commit...');
  await sees('Compare against a commit');
  await searchFor('81458c8');
  await gone('6663ff8');
  await sees('Johnson  81458c8');
  await enter();
  await sees('Against 81458c8');
  await sees('That commit is gone.');
});

test('a commit in History opens what that commit changed', async () => {
  const [first] = fixtures.commit.files;

  const { click, sees } = await open({
    [GIT_ROUTES.commit.path]: fixtures.commit,
    [GIT_ROUTES.commitFile.path]: fixtures.file,
  });

  await click('History');
  await click('Tweak t');
  await sees(`← ${first?.path}`);
  await sees('Welcome, test subject');
});

test('ticked files are staged and discarded together', async () => {
  const { press, sees, gone, postedAll, posted } = await open({ [PREVIEW]: DISCARD });

  await press('j');
  await sees('x Discard');
  await press('t');
  await sees('s Stage 1 file');
  await press('j');
  await press('t');
  await sees('x Discard 2 files');
  await press('x');
  expect(await posted(PREVIEW)).toEqual({
    kind: 'discard',
    selection: { paths: ['index.html', 'notes.md'] },
  });
  await sees('It would lose');
  await press('q');
  await gone('It would lose');
  await press('s');
  await sees('a Stage all');

  expect(await postedAll(ACTION, 1)).toEqual([staging('stage', 'index.html', 'notes.md')]);
});

test('picks the model that writes commit messages, and saves it', async () => {
  const { press, searchFor, sees, gone, enter, posted } = await open({
    '/api/settings': { revision: 4, settings: { theme: 'one-dark' } },
    '/api/models/available': {
      models: [conversationFixture().agent.model],
      workspace: { path: null, branch: null },
    },
  });

  await sees('c Commit');
  await press('c');
  await sees('ctrl+t Model');
  await press('t', { ctrl: true });
  await sees('For commit messages');
  await sees('Default model');
  await searchFor('opus');
  await gone('Default model');
  await sees(' 1M ');
  await enter();

  const { provider, id } = conversationFixture().agent.model;

  expect(await posted('/api/settings')).toEqual({
    revision: 4,
    settings: { theme: 'one-dark', gitCommitModel: `${provider}/${id}` },
  });
  await sees('Commit 1 staged file');
});

test('the message is locked while it commits, and what is typed meanwhile runs nothing', async () => {
  let finish = () => {};

  const { press, enter, type, sees, frame, postedAll } = await open({
    [ACTION]: () =>
      new Promise((resolve) => {
        finish = () => resolve(fixtures.results.done);
      }),
  });

  await press('c');
  await sees('Commit 1 staged file');
  await type('Add the banner');
  await enter();
  await sees('Committing...');
  await postedAll(ACTION, 1);
  await type('usa');
  await enter();
  await sees('Add the banner ');
  expect(await frame()).not.toContain('bannerusa');
  finish();
  await sees('Press u to undo it.');
  await press('u');
  await postedAll(GIT_ROUTES.undo.path, 1);
  expect(await postedAll(ACTION, 1)).toHaveLength(1);
});

test('the message is locked while one is generated, until that is stopped', async () => {
  const { press, type, sees, gone, frame } = await open({
    [GIT_ROUTES.commitMessage.path]: () => new Promise(() => {}),
  });

  await press('c');
  await sees('Commit 1 staged file');
  await type('Mine');
  await sees('Mine');
  await press('o', { ctrl: true });
  await sees('Generating a message...');
  await type(' lost');
  await sees('ctrl+o Stop generating');
  expect(await frame()).not.toContain('Mine lost');
  await press('o', { ctrl: true });
  await gone('Generating a message...');
  await type(' again');
  await sees('Mine again');
});

test('an undo that was refused can be tried again, also after staging a file', async () => {
  const answers = [fixtures.results.refused, { outcome: 'done', message: 'Undid it.' }];

  const results = [fixtures.results.done, { outcome: 'done', message: 'Staged index.html.' }];

  const { press, enter, type, sees, gone, postedAll } = await open({
    [ACTION]: () => results.shift(),
    [GIT_ROUTES.undo.path]: () => answers.shift(),
  });

  await press('c');
  await sees('Commit 1 staged file');
  await type('Add the banner');
  await enter();
  await sees('u Undo');
  await press('s');
  await postedAll(ACTION, 2);
  await press('u');
  await sees('so this waits until it');
  await press('u');
  await sees('Undid it.');
  await gone('u Undo');

  expect(await postedAll(GIT_ROUTES.undo.path, 2)).toEqual([
    { id: 'undo-id', override: false },
    { id: 'undo-id', override: false },
  ]);
});

test('every action refused while Visor works is named, and all of them run anyway', async () => {
  const answers: ((result: object) => void)[] = [];

  const { press, click, sees, postedAll } = await open({
    [ACTION]: () =>
      new Promise((resolve) => {
        answers.push(resolve);
      }),
  });

  await press('j');
  await sees('x Discard');
  await press('s');
  await press('s');
  await postedAll(ACTION, 1);
  answers[0]?.(fixtures.results.refused);
  await postedAll(ACTION, 2);
  answers[1]?.(fixtures.results.refused);
  await sees('Stage: index.html');
  await sees('Stage: notes.md');
  await click('Run anyway');
  await postedAll(ACTION, 3);
  answers[2]?.(fixtures.results.done);

  expect((await postedAll(ACTION, 4)).slice(2)).toEqual([
    { ...staging('stage', 'index.html'), override: true },
    { ...staging('stage', 'notes.md'), override: true },
  ]);
  answers[3]?.(fixtures.results.failed);
  await sees('Lint found 2 problems');
});

test('a commit that finishes while you are in a pop-up leaves you there', async () => {
  let finish = () => {};

  const { press, enter, searchFor, type, sees, frame, postedAll } = await open({
    [ACTION]: () =>
      new Promise((resolve) => {
        finish = () => resolve(fixtures.results.done);
      }),
  });

  await press('c');
  await sees('Commit 1 staged file');
  await type('Add the banner');
  await enter();
  await postedAll(ACTION, 1);
  await press('p', { ctrl: true });
  await sees('Switch chats, find work or run a command');
  await searchFor('qx');
  await sees('Nothing matches.');
  finish();
  await sees('Press u to undo it.');
  await type('au');
  await sees('qxau');
  expect(await frame()).toContain('Switch chats, find work or run a command');
  expect(await postedAll(ACTION, 1)).toHaveLength(1);
});

test('History offers the actions of the commit with the cursor before one is chosen', async () => {
  const { click, sees } = await open();

  await click('History');
  await sees('r Actions');
  await click('r Actions');
  await sees('Copy SHA');
});

type GitChat = Awaited<ReturnType<typeof open>>;

const leaveChat = async ({ press, enter, searchFor, sees }: GitChat) => {
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await searchFor('New chat');
  await enter();
  await sees('enter Start');
};

const comeBack = async ({ press, click, searchFor, sees }: GitChat) => {
  await press('p', { ctrl: true });
  await sees('Switch chats');
  await searchFor('Fix the login');
  await click('Fix the login redirect');
  await sees('Reply to Visor');
  await press('g', { ctrl: true });
  await sees('m More');
};

test('a commit still running when you come back keeps its message locked', async () => {
  let finish = () => {};

  const chat = await open({
    [ACTION]: () =>
      new Promise((resolve) => {
        finish = () => resolve(fixtures.results.done);
      }),
  });

  const { press, enter, type, sees, gone, postedAll } = chat;

  await press('c');
  await sees('Commit 1 staged file');
  await type('Add the banner');
  await enter();
  await sees('Committing...');
  await leaveChat(chat);
  await comeBack(chat);
  await press('c');
  await sees('Committing...');
  await enter();
  finish();
  await sees('Press u to undo it.');
  await gone('Committing...');
  expect(await postedAll(ACTION, 1)).toHaveLength(1);
});

test('a commit that finishes while you are away names its chat, and can be undone there', async () => {
  let commit = () => {};
  let undo = () => {};

  const chat = await open({
    [ACTION]: () =>
      new Promise((resolve) => {
        commit = () => resolve(fixtures.results.done);
      }),
    [GIT_ROUTES.undo.path]: () =>
      new Promise((resolve) => {
        undo = () => resolve({ outcome: 'done', message: 'Undid it.' });
      }),
  });

  const { press, enter, type, sees, gone, frame, postedAll } = chat;

  await press('c');
  await sees('Commit 1 staged file');
  await type('Add the banner');
  await enter();
  await sees('Committing...');
  await leaveChat(chat);
  commit();
  await sees('In "Fix the login redirect": Committed');
  expect(await frame()).not.toContain('Press u');
  await comeBack(chat);
  await sees('u Undo');
  await press('u');
  await postedAll(GIT_ROUTES.undo.path, 1);

  await leaveChat(chat);
  await comeBack(chat);
  await press('u');
  undo();
  await sees('Undid it.');
  await gone('u Undo');

  expect(await postedAll(GIT_ROUTES.undo.path, 1)).toEqual([{ id: 'undo-id', override: false }]);
});

test('a chat in a VM brings its commits back, and says which branch they are on', async () => {
  const vm = {
    name: 'devvm-app',
    folder: '/work/app',
    clone: true,
    running: true,
    network: 'allowlist',
    image: 'base',
    desktop: false,
  };

  const { press, click, sees, posted } = await open(
    {
      '/api/tools': { vm: true },
      '/api/vms': [vm],
      '/api/vms/bring-back': { message: 'Brought back devvm/main (1 commit)' },
    },
    {},
    { vm: '/work/app', workspaceRuntime: 'vm' },
  );

  await press('m');
  await click('Bring commits back');
  expect(await posted('/api/vms/bring-back')).toEqual({ folder: '/work/app' });
  await sees('Brought back devvm/main');
});

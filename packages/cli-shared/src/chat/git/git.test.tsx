import { afterEach, expect, test } from 'bun:test';

import { GIT_ROUTES } from '@visor/shared/git/git';
import type { GitStatus } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { chatTicket, conversationFixture } from '../backend/conversation.fixture';
import { openChat } from '../screen/chat-driver.fixture';

const ACTION = GIT_ROUTES.action.path;
const PREVIEW = GIT_ROUTES.preview.path;

const DISCARD = {
  summary: 'Discard index.html',
  lost: ['Unstaged changes to index.html'],
  details: [],
  undoable: false,
  confirm: 'discard-token',
  alternatives: [],
};

const PUSH = {
  summary: 'Push to origin: 1 commit goes up',
  lost: [],
  details: ['81458c8 Greet test subjects by name'],
  undoable: true,
  confirm: 'push-token',
  alternatives: [],
};

let chat: Awaited<ReturnType<typeof openChat>> | undefined;

afterEach(async () => {
  await chat?.close();
  chat = undefined;
});

const open = async (answers: Record<string, unknown> = {}, status: Partial<GitStatus> = {}) => {
  chat = await openChat(
    conversationFixture({ ticket: { ...chatTicket, repository: '/work/app' } }),
    {
      [GIT_ROUTES.status.path]: { ...fixtures.status, ...status },
      [GIT_ROUTES.graph.path]: fixtures.graph,
      [GIT_ROUTES.ask.path]: fixtures.ask,
      [ACTION]: { outcome: 'done', message: 'All done.' },
      ...answers,
    },
  );

  await chat.sees('Reply to Visor...');
  await chat.press('g', { ctrl: true });
  await chat.sees('m More');

  return chat;
};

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

test('a push shows what goes up, and sends it once confirmed', async () => {
  const { press, enter, sees, posted } = await open({ [PREVIEW]: PUSH });

  await press('P', { shift: true });
  await sees('81458c8 Greet test subjects by name');
  await enter();
  expect(await posted(ACTION)).toEqual({
    action: { kind: 'push', branch: fixtures.status.branch, remote: 'origin', force: false },
    confirm: 'push-token',
    override: false,
  });
});

test('a pull whose branches diverged offers a rebase, which is previewed in turn', async () => {
  const { press, click, sees, postedAll } = await open({ [PREVIEW]: fixtures.previews.pull });

  await press('p');
  await sees('have both moved on');
  await click('Rebase onto upstream');
  expect(await postedAll(PREVIEW, 2)).toEqual([
    { kind: 'pull' },
    { kind: 'rebase', onto: fixtures.status.upstream.name },
  ]);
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
    { [PREVIEW]: { ...DISCARD, summary: 'Abort the rebase', lost: ['Any conflicts resolved'] } },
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
  const { press, click, type, enter, sees, gone, frame } = await open({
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
  await type('81458c8');
  await gone('6663ff8');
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

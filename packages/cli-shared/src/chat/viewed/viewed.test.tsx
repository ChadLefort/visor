import { afterEach, expect, test } from 'bun:test';

import { icons } from '@visor/cli-shared/theme/icons';
import { GIT_ROUTES } from '@visor/shared/git/git';
import fixtures from '@visor/shared/git/git.fixtures.json';

import { gitChat } from '../git/git-chat.fixture';

const { open, close } = gitChat();

afterEach(close);

const { answer } = fixtures.compare;
const BANNER = { path: 'src/banner.ts', change: 'added', added: 1, removed: 0 } as const;
const PAGE = { path: 'index.html', change: 'modified', added: 1, removed: 1 } as const;
const NOTES = { path: 'notes.md', change: 'untracked' } as const;

const openChanges = (patch = answer.patch) =>
  open(
    {
      '/api/tickets/chat-1/diff': { ...answer, patch },
      [GIT_ROUTES.commit.path]: { ...fixtures.commit, files: [BANNER, PAGE] },
      [GIT_ROUTES.commitFile.path]: fixtures.file,
    },
    { staged: [BANNER], unstaged: [PAGE, NOTES] },
  );

test('marks a file viewed in its diff and in Changes, and counts them', async () => {
  const { click, gone, press, sees } = await openChanges();

  await click('banner.ts');
  await click('w Viewed');
  await sees(`2 of 3  ${icons.eye} 1`);
  await sees('1 of 2 viewed');
  await sees('w Unmark');
  await press('q');
  await gone('2 of 3');
  await press('j');
  await press('w');
  await sees('2 of 2 viewed');
  await press('w');
  await sees('1 of 2 viewed');
  await press('k');
  await press('w');
  await sees('0 of 2 viewed');
});

test('a mark is kept when you leave, and goes once the file changes', async () => {
  const first = await openChanges();

  await first.click('banner.ts');
  await first.click('w Viewed');
  await first.sees('1 of 2 viewed');
  await first.leave();

  const second = await openChanges();

  await second.sees('1 of 2 viewed');
  await second.leave();

  const third = await openChanges(answer.patch.replace('371353d', '471353d'));

  await third.click('banner.ts');
  await third.sees('w Viewed');
  await third.sees('0 of 2 viewed');
});

test("marks a commit's file, and no file Git doesn't track yet", async () => {
  const { click, enter, press, sees, frame } = await openChanges();

  await click('notes.md');
  await sees('3 of 3');
  expect(await frame()).not.toContain('w Viewed');
  await press('q');
  await press('L');
  await sees('r Actions');
  await enter();
  await sees('v Pick lines');
  await click('w Viewed');
  await sees(`1 of 2  ${icons.eye} 1`);
});

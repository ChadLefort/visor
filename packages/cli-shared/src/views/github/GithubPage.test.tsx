import { afterEach, expect, test } from 'bun:test';
import { rm } from 'node:fs/promises';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import type { View } from '@visor/cli-shared/app/view';
import { sharedViews } from '@visor/cli-shared/app/views';
import { fixtureBackend } from '@visor/cli-shared/chat/backend/backend.fixture';
import { dashboardFixture } from '@visor/cli-shared/chat/backend/conversation.fixture';
import { sharedStatePath } from '@visor/cli-shared/cli/state';
import { restoreEnv } from '@visor/cli-shared/env.fixture';
import {
  githubFixture,
  pullFixture,
  runFixture,
} from '@visor/cli-shared/features/github/client.fixture';

import { worktreesFixture } from '../worktrees/worktrees.fixture';

const definition = { sections: [], views: sharedViews };

const WIDE = 140;
const NARROW = 80;

const cleanups: (() => Promise<void>)[] = [];

const originalEnv = { ...process.env };

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup();

  await rm(sharedStatePath('pages.json'), { force: true });
  restoreEnv(originalEnv);
});

const REVIEW = pullFixture(415, 'Cut the cold start in half', { author: 'atlas' });
const FAILING = pullFixture(412, 'Keep the login path', { checks: 'failed' });
const READY = pullFixture(409, 'Remember the panel width', { review: 'approved' });

const PORTALS = {
  nameWithOwner: 'aperture/portals',
  description: '',
};

const LOG = [
  'Expected: "/chambers/4"',
  '##[error]Process completed with exit code 1.',
  'Post job cleanup.',
]
  .map((line) => `unit\tRun tests\t2026-01-05T10:00:00.0000000Z ${line}`)
  .join('\n');

const DIFF = `diff --git a/src/next-path.ts b/src/next-path.ts
--- a/src/next-path.ts
+++ b/src/next-path.ts
@@ -1 +1 @@
-export const nextPath = '/';
+export const nextPath = saved;
`;

const openGithub = async (
  width = WIDE,
  initialView: View = { name: 'github' },
  given: Partial<Parameters<typeof openShell>[0]> = {},
) => {
  const answers = githubFixture({
    reviews: [REVIEW],
    mine: [FAILING, READY],
    runs: [runFixture(71, 'Deploy')],
    log: LOG,
    diff: DIFF,
  });

  const backend = fixtureBackend();

  backend.show('/api/events', dashboardFixture());

  const page = await openShell({
    definition,
    width,
    initialView,
    github: answers.github,
    chats: backend.chats,
    ...given,
  });

  cleanups.push(async () => {
    await page.leave();
    await backend.close();
  });

  return { ...page, ...answers };
};

test('the pull request beside the list follows the lit row, down to a run', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.press('j');
  await page.sees('What 412 does.');
  await page.press('j');
  await page.press('j');
  await page.sees('Keep the login path');
  await page.gone('What 412 does.');
  await page.sees('Started');
});

test('approving asks first, and Cancel approves nothing', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.press('a');
  await page.sees('Approve #415?');
  await page.press('n');
  await page.gone('Approve #415?');
  expect(page.approved).toEqual([]);

  await page.press('a');
  await page.sees('Approve #415?');
  await page.press('y');
  await page.sees('Approved #415');
  expect(page.approved).toEqual([415]);
});

test('merging starts on Cancel, says how, and sends the commit you were looking at', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.press('j');
  await page.press('j');
  await page.sees('What 409 does.');
  await page.press('m');
  await page.sees('Squash and merge into main.');
  await page.enter();
  await page.gone('Merge #409?');
  expect(page.merged).toEqual([]);

  await page.press('m');
  await page.sees('Merge #409?');
  await page.press('y');
  await page.sees('Merged #409');
  expect(page.merged).toEqual([{ number: 409, method: 'SQUASH', head: 'head-of-409' }]);
});

test('your own pull request offers no approval, on the list or on its own', async () => {
  const page = await openGithub(NARROW, {
    name: 'github-pr-detail',
    repo: 'aperture/portals',
    prNumber: 409,
  });

  await page.sees('Merge');
  expect(await page.frame()).not.toContain('Approve ');
});

test('a failed check folds open to the log around its error, and stays open on return', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.press('j');
  await page.sees('What 412 does.');
  await page.enter();
  await page.enter();
  await page.sees('Expected: "/chambers/4"');
  expect(await page.frame()).not.toContain('Post job cleanup.');

  await page.press('v');
  await page.sees('Post job cleanup.');
  await page.press('h');
  await page.sees('What 412 does.');
  await page.sees('Expected: "/chambers/4"');
});

test('Tab shows the changes, with the first file open', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.enter();
  await page.press('TAB');
  await page.sees('src/next-path.ts');
  await page.sees('export const nextPath = saved;');
  await page.enter();
  await page.gone('export const nextPath = saved;');
});

test('failing checks go to a new chat with the pull request attached', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.press('j');
  await page.sees('What 412 does.');
  await page.press('f');
  await page.sees('Fix the failing checks on #412.');
  await page.sees('portals#412');
});

test('a narrow window shows the list or the pull request, not both', async () => {
  const page = await openGithub(NARROW);

  await page.sees('Cut the cold start in half');
  expect(await page.frame()).not.toContain('What 415 does.');
  await page.enter();
  await page.sees('What 415 does.');
  expect(await page.frame()).not.toContain('Needs your review');
  await page.press('h');
  await page.sees('Needs your review');
});

test('a click on a row shows it and leaves the keys on the list', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.click('Remember the panel width');
  await page.sees('What 409 does.');
  await page.press('k');
  await page.sees('What 412 does.');
});

test('a folder without a repository says so, and you can pick one', async () => {
  const page = await openShell({
    definition,
    width: WIDE,
    initialView: { name: 'github' },
    github: {
      ...githubFixture({ mine: [READY] }).github,
      repository: async () => ({ ok: false, error: 'not a git repository' }),
      repositories: async () => ({ ok: true, data: [PORTALS] }),
    },
  });

  cleanups.push(page.leave);
  await page.sees('No GitHub repository here.');
  await page.press('R');
  await page.sees('aperture/portals');
  await page.enter();
  await page.sees('What 409 does.');
});

test('a list you hid stays hidden the next time, and a narrow window still starts on it', async () => {
  const page = await openGithub();

  await page.sees('Needs your review');
  await page.press('e', { ctrl: true });
  await page.gone('Needs your review');
  await page.leave();

  const again = await openGithub();

  await again.sees('What 415 does.');
  expect(await again.frame()).not.toContain('Needs your review');
  await again.leave();

  const narrow = await openGithub(NARROW);

  await narrow.sees('Needs your review');
  await narrow.leave();
});

test("a pull request links the worktree on its branch, unless it's another repository's", async () => {
  const fixture = await worktreesFixture();

  cleanups.push(fixture.remove);

  const pull = pullFixture(420, 'Serve the shop', { branch: 'hosted' });

  const other = pullFixture(421, 'Serve the lab', {
    branch: 'hosted',
    repository: 'aperture/lab',
  });

  const page = await openGithub(WIDE, undefined, {
    github: githubFixture({ mine: [pull, other] }).github,
    managed: fixture.managed,
    worktree: { repo: fixture.repo, root: fixture.root },
  });

  await page.sees('Worktree hosted');
  await page.press('j');
  await page.sees('What 421 does.');
  expect(await page.frame()).not.toContain('Worktree hosted');
  await page.press('k');
  await page.sees('Worktree hosted');
  await page.press('w');
  await page.sees('Port 3001');
});

test('merge asks at once, and offers no yes until it knows how', async () => {
  const { promise, resolve } = Promise.withResolvers<{ ok: true; data: 'SQUASH' }>();
  const { github, merged } = githubFixture({ mine: [READY] });

  const page = await openGithub(WIDE, undefined, {
    github: { ...github, mergeMethod: () => promise },
  });

  await page.sees('What 409 does.');
  await page.press('m');
  await page.sees('Checking how this repository merges...');
  await page.press('y');
  resolve({ ok: true, data: 'SQUASH' });
  await page.sees('Squash and merge into main.');
  expect(merged).toEqual([]);
  await page.press('y');
  await page.sees('Merged #409');
});

test('a pull request that leaves the list hands the keys to its neighbour', async () => {
  const mine = [FAILING, pullFixture(410, 'Paint the walls'), READY];
  const { github } = githubFixture({ mine });

  const page = await openGithub(WIDE, undefined, {
    github: { ...github, mine: async () => ({ ok: true, data: [...mine] }) },
  });

  await page.sees('What 412 does.');
  await page.press('j');
  await page.sees('What 410 does.');
  mine.splice(1, 1);
  await page.press('r');
  await page.gone('Paint the walls');
  await page.sees('What 409 does.');
});

test('a run says its branch, and / finds it', async () => {
  const page = await openGithub();

  await page.sees('What 415 does.');
  await page.press('/');
  await page.type('login deploy');
  await page.sees('Deploy');
  await page.enter();
  await page.sees('Started');
});

test('refresh works with nothing listed', async () => {
  const mine: ReturnType<typeof pullFixture>[] = [];
  const { github } = githubFixture({ mine });

  const page = await openGithub(WIDE, undefined, {
    github: { ...github, mine: async () => ({ ok: true, data: [...mine] }) },
  });

  await page.sees('No open pull requests.');
  mine.push(READY);
  await page.press('r');
  await page.sees('What 409 does.');
});

test('the keys for a whole log are listed like any page', async () => {
  const page = await openGithub(WIDE, {
    name: 'github-log-viewer',
    repo: 'aperture/portals',
    jobId: 1,
    jobName: 'unit',
  });

  await page.sees('Post job cleanup.');
  await page.press(' ');
  await page.sees('On this page');
  await page.click('Filter');
  await page.type('cleanup');
  await page.sees('1/3 lines');
});

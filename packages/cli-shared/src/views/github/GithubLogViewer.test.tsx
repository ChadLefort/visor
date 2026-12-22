import { afterEach, expect, mock, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import { githubFixture } from '@visor/cli-shared/features/github/client.fixture';

let page: Awaited<ReturnType<typeof openShell>> | undefined;

afterEach(async () => {
  await page?.leave();
  page = undefined;
});

test.each(['h', 'q'])('%s leaves the log once, so the view behind it stays', async (key) => {
  const onExit = mock(async () => {});

  page = await openShell({
    definition: { sections: [], views: sharedViews, worktree: { label: 'Worktree' } },
    github: githubFixture({ log: 'build passed' }).github,
    initialView: { name: 'github-log-viewer', repo: 'acme/app', jobId: 7, jobName: 'build' },
    onExit,
  });

  await page.sees('build passed');
  await page.press(key);
  expect(onExit).toHaveBeenCalledTimes(1);
});

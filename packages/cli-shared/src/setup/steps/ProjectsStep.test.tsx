import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';

import { openSetup } from '../frame/setup-driver.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

test('adds the repositories a directory holds, without the ones already added', async () => {
  const found = ['/work/portal-gun', '/work/turret', '/work/cube'];

  const page = await openSetup({
    settings: { setupRerun: true },
    projects: ['/work/portal-gun'],
    answers: {
      [API_PATHS.folders]: [{ path: '/work', label: '~/work' }],
      [API_PATHS.checkFolder]: { path: '/work', label: '~/work' },
      [API_PATHS.projectRepositories]: found.map((path) => ({
        path,
        name: path.replace('/work/', ''),
      })),
    },
  });

  cleanups.push(page.leave);
  await page.sees('Step 1 of 8');
  await page.press('5');
  await page.click('Add another directory');
  await page.click('~/work');
  await page.click('Add all 2');
  await page.until(() => page.sentTo(API_PATHS.projects).length > 0);
  expect(page.sentTo(API_PATHS.projects)).toEqual([{ paths: ['/work/turret', '/work/cube'] }]);
});

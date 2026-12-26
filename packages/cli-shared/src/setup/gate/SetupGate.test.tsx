import { afterEach, expect, test } from 'bun:test';

import { API_PATHS } from '@visor/shared/api/api-paths';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';

import { openSetup } from '../frame/setup-driver.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const open = async (...given: Parameters<typeof openSetup>) => {
  const page = await openSetup(...given);

  cleanups.push(page.leave);

  return page;
};

test('opens Home once setup is done', async () => {
  const page = await open({ settings: { setupComplete: true } });

  await page.sees('Needs you');
  expect(await page.frame()).not.toContain('Step 1 of 8');
});

test('starts Visor the first time, and says why when it could not', async () => {
  let starts = 0;

  const page = await open({
    setup: {
      neverStarted: () => true,
      start: async () => {
        starts += 1;

        if (starts === 1) throw new Error('Port 3141 is taken.');

        return true;
      },
    },
  });

  await page.sees('Port 3141 is taken.');
  await page.click('Try again');
  await page.sees('Step 1 of 8');
  expect(starts).toBe(2);
});

test('keeps the loader up until the settings say setup comes first', async () => {
  const asked = Promise.withResolvers<void>();
  const answer = Promise.withResolvers<unknown>();

  const page = await open({
    setup: { neverStarted: () => true, start: async () => true },
    answers: {
      [API_PATHS.settings]: () => {
        asked.resolve();

        return answer.promise;
      },
    },
  });

  await asked.promise;
  expect(await page.frame()).toContain('Starting Visor for the first time');
  answer.resolve({
    revision: 1,
    settings: { setupComplete: false, jiraBoard: DEFAULT_JIRA_BOARD, jiraEnabled: false },
  });
  await page.sees('Step 1 of 8');
});

test('lets the rest of visor open when Visor does not start', async () => {
  const page = await open({
    settings: { setupComplete: true },
    setup: {
      neverStarted: () => true,
      start: async () => {
        throw new Error('Port 3141 is taken.');
      },
    },
  });

  await page.click('Open Home without it');
  await page.sees('Needs you');
});

test('runs again from Tools, with everything still in place', async () => {
  const page = await open({ settings: { setupComplete: true } });

  await page.sees('Needs you');
  await page.press('t');
  await page.click('Run setup again');
  await page.sees('Step 1 of 8');
  expect(page.settings()).toMatchObject({ setupComplete: false, setupRerun: true });
});

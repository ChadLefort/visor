import { afterEach, expect, test } from 'bun:test';

import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';

import { openSetup } from '../frame/setup-driver.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const BOARD = { ...DEFAULT_JIRA_BOARD, id: 7, name: 'Test Chambers', projectKeys: ['TEST'] };

const openJira = async (...[given]: Parameters<typeof openSetup>) => {
  const page = await openSetup({
    ...given,
    settings: { setupRerun: true, ...given?.settings },
    answers: {
      [API_PATHS.jiraConnection]: { connected: true, site: 'https://jira.example' },
      ...given?.answers,
    },
  });

  cleanups.push(page.leave);
  await page.sees('Step 1 of 8');
  await page.press('6');
  await page.sees('Step 6 of 8');

  return page;
};

test('picks a board, or skips when there is none yet', async () => {
  const page = await openJira({
    answers: {
      [API_PATHS.jiraBoards]: {
        boards: [
          { id: 7, name: 'Test Chambers', type: 'scrum' },
          { id: 8, name: 'Cafeteria', type: 'kanban' },
        ],
        complete: true,
        readAt: '2026-12-23T00:00:00.000Z',
      },
    },
  });

  const picked = apiPath('defaultJiraBoard', { id: '8' });

  await page.click('Board');
  await page.click('Cafeteria');
  await page.until(() => page.sentTo(picked).length > 0);
  await page.click('Skip');
  await page.sees('Step 7 of 8');
});

test('links more than one project to a key, and turns on intake', async () => {
  const page = await openJira({
    settings: { jiraBoard: BOARD },
    projects: ['/work/portal-gun', '/work/turret'],
  });

  await page.click('TEST tickets work in');
  await page.sees('Projects for TEST');
  await page.click('turret');
  await page.until(() => 'jiraProjects' in page.settings());
  await page.until((frame) => /turret +first/.test(frame));
  await page.click('portal-gun');

  await page.until(() =>
    Bun.deepEquals(page.settings().jiraProjects, { TEST: ['/work/turret', '/work/portal-gun'] }),
  );

  await page.press('ESCAPE');
  await page.sees('turret, portal-gun');
  await page.click('Start assigned Jira tickets');
  await page.until(() => page.settings().jiraEnabled === true);
});

test('sends someone without the app to the address their browser can open', async () => {
  const page = await openJira({ settings: { jiraBoard: BOARD }, setup: { hasApp: false } });

  await page.sees('/settings/jira');
  await page.sees('in your browser');
});

const SHARED = 'https://visor-aperture.local:3141';

const openOverSsh = (state: string) =>
  openJira({
    settings: { jiraBoard: BOARD },
    setup: { hasApp: false, overSsh: true },
    answers: { [API_PATHS.sharing]: { state, url: SHARED } },
  });

test('gives someone over SSH the shared address', async () => {
  const page = await openOverSsh('advertising');

  await page.sees(`${SHARED}/settings/jira`);
});

test('asks someone over SSH to turn on sharing when it is off', async () => {
  const page = await openOverSsh('off');
  const frame = await page.until((drawn) => drawn.includes('visor durable share') && drawn);

  expect(frame).not.toContain('/settings/jira');
  expect(frame).not.toContain('127.0.0.1');
});

test('says what is missing when Jira is not connected, and checks again', async () => {
  let connected = false;

  const page = await openJira({
    answers: { [API_PATHS.jiraConnection]: () => ({ connected }) },
  });

  await page.sees('Check again');
  connected = true;
  await page.press('r');
  await page.sees('Connected to Jira');
  expect(page.sentTo(API_PATHS.refreshSetup)).toHaveLength(1);
});

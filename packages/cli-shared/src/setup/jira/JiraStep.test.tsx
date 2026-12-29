import { afterEach, expect, test } from 'bun:test';

import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { JIRA_LOGIN_COPY } from '@visor/shared/jira/jira-login';
import type { JiraSavedLogin } from '@visor/shared/jira/jira-login';
import { DEFAULT_JIRA_BOARD } from '@visor/shared/jira/jira-panel';
import { JIRA_DISCONNECTED } from '@visor/shared/jira/my-tickets';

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

test('shows the shared address once sharing is on', async () => {
  let state = 'off';

  const page = await openJira({
    settings: { jiraBoard: BOARD },
    setup: { hasApp: false, overSsh: true },
    answers: { [API_PATHS.sharing]: () => ({ state, url: SHARED }) },
  });

  await page.sees('visor durable share');
  state = 'advertising';
  await page.press('r');
  await page.sees(`${SHARED}/settings/jira`);
});

const ADDRESS = 'aperture.atlassian.net';
const EMAIL = 'chell@aperture.example';
const TOKEN = 'companion-cube';
const REFUSED = `${ADDRESS} didn't accept that email and API token.`;

type Answer = { connected: boolean; site?: string; login?: JiraSavedLogin };

const SIGNED_IN: Answer = {
  connected: true,
  site: `https://${ADDRESS}`,
  login: { url: `https://${ADDRESS}`, email: EMAIL, tokenSet: true },
};

const openLogin = async (first: Answer, refusals: string[] = []) => {
  let answer = first;
  const frames: string[] = [];

  const page = await openJira({
    answers: {
      [API_PATHS.jiraConnection]: () => answer,
      [`POST ${API_PATHS.jiraConnection}`]: () => {
        const error = refusals.shift();

        if (error) return Response.json({ error }, { status: 400 });

        const body = page.sentTo(API_PATHS.jiraConnection).at(-1);

        answer = Bun.deepEquals(body, { remove: true }) ? { connected: false } : SIGNED_IN;

        return answer;
      },
    },
  });

  return {
    ...page,
    frames,
    sent: () => page.sentTo(API_PATHS.jiraConnection),
    enters: async (text: string, shown = text) => {
      await page.type(text);
      await page.sees(shown);
      frames.push(await page.frame());
      await page.enter();
    },
  };
};

const DOTS = '•'.repeat(TOKEN.length);

test('a refused login says why and keeps what was typed, and an accepted one goes on to the boards', async () => {
  const page = await openLogin({ connected: false }, [REFUSED]);

  await page.click(JIRA_DISCONNECTED.title);
  await page.sees(JIRA_LOGIN_COPY.addressExample);
  await page.enters(ADDRESS);
  await page.sees(JIRA_LOGIN_COPY.emailExample);
  await page.enters(EMAIL);
  await page.sees(JIRA_LOGIN_COPY.tokenAbout);
  await page.enters(TOKEN, DOTS);
  await page.sees(REFUSED);
  await page.sees(DOTS);
  page.frames.push(await page.frame());
  await page.click(JIRA_LOGIN_COPY.address);
  await page.gone(JIRA_LOGIN_COPY.tokenAbout);
  await page.sees(ADDRESS);
  await page.enter();
  await page.sees(EMAIL);
  await page.enter();
  await page.sees(DOTS);
  await page.enter();
  await page.sees('Connected to Jira');
  await page.sees('Choose the one Visor follows');
  await page.gone(JIRA_LOGIN_COPY.tokenAbout);
  page.frames.push(await page.frame());

  const typed = { url: ADDRESS, email: EMAIL, token: TOKEN };

  expect(page.sent()).toEqual([typed, typed]);
  expect(page.frames.join()).not.toContain(TOKEN);
  await page.enter();
  await page.sees('Jira board');
});

test('fills in a suggested login, and still wants a token', async () => {
  const url = `https://${ADDRESS}`;

  const page = await openLogin({
    connected: false,
    login: { url, email: EMAIL, tokenSet: false },
  });

  await page.click(JIRA_DISCONNECTED.title);
  await page.sees(url);
  await page.enter();
  await page.sees(EMAIL);
  await page.enter();
  await page.sees(JIRA_LOGIN_COPY.tokenAbout);
  await page.enter();
  expect(page.sent()).toEqual([]);
  await page.click(JIRA_LOGIN_COPY.tokenLink);
  await page.until(() => page.backend.opened.length > 0);
  expect(page.backend.opened).toEqual([JIRA_LOGIN_COPY.tokenUrl]);
  await page.paste(TOKEN);
  await page.sees(DOTS);
  await page.enter();
  await page.sees('Connected to Jira');
  expect(page.sent()).toEqual([{ url, email: EMAIL, token: TOKEN }]);
});

test('saves the same account without its token, and wants one for another', async () => {
  const page = await openLogin(SIGNED_IN);

  await page.click('Connected to Jira');
  await page.sees(JIRA_LOGIN_COPY.address);
  await page.enter();
  await page.sees(EMAIL);
  await page.enters('.org');
  await page.sees(JIRA_LOGIN_COPY.tokenAbout);
  await page.gone(JIRA_LOGIN_COPY.tokenSaved);
  await page.enter();
  expect(page.sent()).toEqual([]);
  await page.click(JIRA_LOGIN_COPY.email);
  await page.gone(JIRA_LOGIN_COPY.tokenAbout);

  for (const _ of '.org') await page.press('BACKSPACE');

  await page.enter();
  await page.sees(JIRA_LOGIN_COPY.tokenSaved);
  await page.enter();
  await page.gone(JIRA_LOGIN_COPY.tokenAbout);
  expect(page.sent()).toEqual([{ url: `https://${ADDRESS}`, email: EMAIL }]);
});

test('disconnects only after asking', async () => {
  const page = await openLogin(SIGNED_IN);

  await page.sees('Connected to Jira');
  await page.press('k');
  await page.press('x');
  await page.sees(JIRA_LOGIN_COPY.disconnectAsk);
  expect(page.sent()).toEqual([]);
  await page.press('y');
  await page.sees(JIRA_DISCONNECTED.title);
  expect(page.sent()).toEqual([{ remove: true }]);
});

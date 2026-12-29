import { expect, test } from 'bun:test';

import { JiraLoginUpdateSchema } from '@visor/shared/jira/jira-login';
import type { JiraLoginUpdate } from '@visor/shared/jira/jira-login';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { openJiraLogins } from './login';
import type { JiraLogins } from './login';
import { JIRA_LOGIN } from './login.fixture';
import { createJiraRest } from './panel';
import type { JiraLogin } from './panel';

const { url, email, token } = JIRA_LOGIN;

const open = async (saved?: JiraLogin, answer = () => Response.json({ accountId: 'me' })) => {
  const row = createMemorySecretRows(saved ? { jira: saved } : {})('jira');
  const asked: { url: string; authorization: string | null }[] = [];

  const logins = await openJiraLogins({
    row,
    cliLogin: async () => ({ url: 'https://cli.example.com', email: 'cli@example.com' }),
    connect: (login) =>
      createJiraRest({
        login,
        fetch: (async (to: string, init?: RequestInit) => {
          asked.push({ url: to, authorization: new Headers(init?.headers).get('authorization') });

          return answer();
        }) as typeof fetch,
      }),
  });

  return {
    row,
    asked,
    logins,
    save: (input: JiraLoginUpdate) => logins.save(input, async () => {}),
  };
};

const leftBy = async (logins: JiraLogins, input: JiraLoginUpdate) => {
  let left: unknown;

  await logins.save(input, async (changed) => void (left = changed));

  return left;
};

const signed = (login: JiraLogin) => `Basic ${btoa(`${login.email}:${login.token}`)}`;

test('a login is checked with Jira before it is saved, and the token never comes back', async () => {
  const { row, asked, logins, save } = await open();

  expect(await logins.view()).toEqual({
    url: 'https://cli.example.com',
    email: 'cli@example.com',
    tokenSet: false,
  });
  expect(logins.rest()).toBeUndefined();

  await save(
    JiraLoginUpdateSchema.parse({ url: 'example.atlassian.net/jira/boards/1', email, token }),
  );

  expect(asked).toEqual([{ url: `${url}/rest/api/3/myself`, authorization: signed(JIRA_LOGIN) }]);
  expect(await row.read()).toEqual(JIRA_LOGIN);
  expect(await logins.view()).toEqual({ url, email, tokenSet: true });
  expect(logins.site()).toBe(url);
});

test('a login Jira refuses, or an address nothing answers at, leaves the saved one in place', async () => {
  const refusing = await open(JIRA_LOGIN, () => new Response('{}', { status: 401 }));
  const before = refusing.logins.rest();

  await expect(refusing.save({ url, email, token: 'wrong' })).rejects.toThrow(
    'didn’t accept that email and API token',
  );
  expect(await refusing.row.read()).toEqual(JIRA_LOGIN);
  expect(refusing.logins.rest()).toBe(before);

  const missing = await open(undefined, () => new Response('', { status: 404 }));

  await expect(missing.save(JIRA_LOGIN)).rejects.toThrow('No Jira answered at');
  expect(await missing.row.read()).toBeUndefined();
});

test('the saved token is kept only for the same account at the same address', async () => {
  const { asked, row, save } = await open(JIRA_LOGIN);

  await save({ url, email });
  expect(await row.read()).toEqual(JIRA_LOGIN);

  asked.length = 0;

  for (const other of [
    { url: 'https://evil.example.com', email },
    { url, email: 'other@example.com' },
  ]) {
    await expect(save(other)).rejects.toThrow('Paste an API token');
  }

  expect(asked).toEqual([]);
});

test('disconnecting forgets the login', async () => {
  const { row, logins, save } = await open(JIRA_LOGIN);

  await save({ remove: true });
  expect(await row.read()).toEqual({ url });
  expect(logins.rest()).toBeUndefined();
  expect(logins.site()).toBeUndefined();
  expect(await logins.view()).toBeUndefined();
});

const OTHER = { url: 'https://other.atlassian.net', email, token: 'other' };

test('a save says whether the account or the whole site changed, even after a disconnect', async () => {
  const { logins } = await open(JIRA_LOGIN);
  const same = { account: false, site: false };

  expect(await leftBy(logins, { url, email, token: 'rotated' })).toEqual(same);
  expect(await leftBy(logins, { url, email: 'caroline@example.com', token })).toEqual({
    account: true,
    site: false,
  });
  expect(await leftBy(logins, { remove: true })).toEqual({ account: true, site: false });
  expect(await leftBy(logins, OTHER)).toEqual({ account: true, site: true });
});

test('a first login at the site the CLI used keeps its boards, and one elsewhere does not', async () => {
  const cli = 'https://cli.example.com';

  expect(
    await leftBy((await open()).logins, { url: cli, email: 'cli@example.com', token }),
  ).toEqual({
    account: false,
    site: false,
  });
  expect(await leftBy((await open()).logins, OTHER)).toMatchObject({ site: true });
});

test('no login is in place while the old one is cleared up, and it stays when that fails', async () => {
  const { row, logins } = await open(JIRA_LOGIN);
  const before = logins.rest();

  const failing = logins.save(OTHER, async () => {
    expect(logins.rest()).toBeUndefined();

    throw new Error('The database is busy.');
  });

  await expect(failing).rejects.toThrow('busy');
  expect(logins.rest()).toBe(before);
  expect(await row.read()).toEqual(JIRA_LOGIN);
  expect(await leftBy(logins, OTHER)).toEqual({ account: true, site: true });
});

test('a disconnect pressed while a login is being checked still wins', async () => {
  const { row, logins, save } = await open();

  await Promise.all([save(JIRA_LOGIN), save({ remove: true })]);
  expect(logins.rest()).toBeUndefined();
  expect(await row.read()).toEqual({ url });
});

test('an address that answers without a Jira account is refused', async () => {
  const { row, save } = await open(undefined, () => Response.json({}));

  await expect(save(JIRA_LOGIN)).rejects.toThrow('No Jira answered at');
  expect(await row.read()).toBeUndefined();
});

test.each([
  { url: 'http://example.atlassian.net', email, token },
  { url: 'https://user:pass@example.atlassian.net', email, token },
  { url: 'https://:pass@example.atlassian.net', email, token },
  { url: 'https://example.atlassian.net:8443', email, token },
  { url: 'localhost', email, token },
  { url, email: 'chell', token },
  { url, email: 'a:b@example.com', token },
  { url, email, token: 'two words' },
  { url, email, token, remove: true },
])('refuses %j', (input) => {
  expect(JiraLoginUpdateSchema.safeParse(input).success).toBe(false);
});

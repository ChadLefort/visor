import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { GithubFailure } from '~/server/github/failures';
import type { GithubFetch } from '~/server/github/rest';

import { copilotUsageSources, saveCopilotOrganization } from './copilot-source';

let directory: string;
let path: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'visor-copilot-source-'));
  path = join(directory, 'visor', 'usage-accounts.json');
});

afterEach(() => rm(directory, { recursive: true, force: true }));

// GitHub as the owner's gh login sees it, by path; anything else is a request it shouldn't make.
const github =
  (answers: Record<string, () => Response>): GithubFetch =>
  async (requested) => {
    const answer = answers[requested];

    if (!answer) throw new Error(`Unexpected request to ${requested}`);

    return answer();
  };

const billing = (login: string) =>
  `organizations/${login}/settings/billing/usage/summary?product=Copilot`;

const savedChoice = async () =>
  (
    await copilotUsageSources(
      path,
      github({ 'copilot_internal/user': () => Response.json({ organization_list: [] }) }),
    )
  ).organization;

describe('the saved choice', () => {
  test('is the owner’s own seat until one is saved, and keeps what else the file says', async () => {
    expect(await savedChoice()).toBeNull();

    await saveCopilotOrganization(path, 'acme');
    expect(await savedChoice()).toBe('acme');
    expect((await stat(path)).mode & 0o777).toBe(0o600);

    await writeFile(
      path,
      JSON.stringify({ 'github-copilot': { organization: 'acme' }, later: true }),
    );
    await saveCopilotOrganization(path, null);

    expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({ later: true });
    expect(await savedChoice()).toBeNull();
  });

  test('a file it can’t read is the owner’s own seat, and saving replaces it', async () => {
    await saveCopilotOrganization(path, null);
    await writeFile(path, '{');

    expect(await savedChoice()).toBeNull();

    await saveCopilotOrganization(path, 'acme');
    expect(await savedChoice()).toBe('acme');
  });
});

describe('copilotUsageSources', () => {
  test('lists the organizations giving the Copilot seat, and which this login reads billing for', async () => {
    await saveCopilotOrganization(path, 'acme');

    const sources = await copilotUsageSources(
      path,
      github({
        'copilot_internal/user': () =>
          Response.json({
            organization_list: [{ login: 'acme' }, { login: 'other-org' }, { login: '../nope' }],
          }),
        [billing('acme')]: () => Response.json({ usageItems: [] }),
        [billing('other-org')]: () => new Response('{}', { status: 404 }),
      }),
    );

    expect(sources).toEqual({
      organization: 'acme',
      github: 'ready',
      organizations: [
        { login: 'acme', readable: true },
        { login: 'other-org', readable: false },
      ],
    });
  });

  test('says when the GitHub CLI has no login, or couldn’t list them, keeping the choice', async () => {
    await saveCopilotOrganization(path, 'acme');

    const signedOut = await copilotUsageSources(path, async () => {
      throw new GithubFailure('signed-out');
    });

    const rejected = await copilotUsageSources(
      path,
      github({ 'copilot_internal/user': () => new Response('{}', { status: 401 }) }),
    );

    const failing = await copilotUsageSources(
      path,
      github({ 'copilot_internal/user': () => new Response('{}', { status: 502 }) }),
    );

    expect(signedOut).toEqual({ organization: 'acme', github: 'signed-out', organizations: [] });
    expect(rejected.github).toBe('signed-out');
    expect(failing).toEqual({ organization: 'acme', github: 'unavailable', organizations: [] });
  });

  test('a personal seat lists no organizations', async () => {
    const sources = await copilotUsageSources(
      path,
      github({ 'copilot_internal/user': () => Response.json({ organization_list: [] }) }),
    );

    expect(sources).toEqual({ organization: null, github: 'ready', organizations: [] });
  });
});

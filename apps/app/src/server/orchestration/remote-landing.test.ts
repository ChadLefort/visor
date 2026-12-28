import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import { BRANCH_NAME } from '@visor/shared/github/github';
import { RequestError } from '@visor/shared/responses';

import { ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import type { LinkedRunBundleRequest } from './linked-runs';
import { landRemote } from './remote-landing';
import type { LandingDependencies } from './remote-landing';
import { bundleReply } from './run-bundle';
import type { RunLook } from './run-report';

const cleanup: string[] = [];

afterEach(async () => {
  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());

  return ran.stdout.toString().trim();
};

const repositories = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-landing-'));
  const run = join(directory, 'run');
  const home = join(directory, 'home');

  cleanup.push(directory);

  for (const repository of [run, home]) {
    Bun.spawnSync(['mkdir', '-p', repository]);
    git(repository, 'init', '-q', '-b', 'main');
    git(repository, 'commit', '-q', '--allow-empty', '-m', `Start ${repository}`);
  }

  git(run, 'checkout', '-q', '-b', 'PROJ-1-api');
  git(run, 'commit', '-q', '--allow-empty', '-m', 'The API part');

  return { run, home, temp: directory, head: git(run, 'rev-parse', 'PROJ-1-api') };
};

const ITEM = { key: 'PROJ-1', kind: 'coding' } as StoredItem;
const RUN = { key: 'run-1', line: 'api', title: 'API part', state: 'working' };

const landing = (
  home: string,
  temp: string,
  fetchBundle: LandingDependencies['fetchBundle'],
  run: object = RUN,
) =>
  ({
    temp,
    harness: () =>
      ({
        snapshot: async (doc: unknown) =>
          doc === ItemDoc ? { item: { ...ITEM, sourceRepo: home } } : { runs: [run] },
      }) as unknown as Harness,
    conversationFor: async () => ({ id: 'orchestrator' }) as unknown as Conversation,
    context: BACKGROUND_CONTEXT,
    identity: async () => 'github.com/acme/site',
    fetchBundle,
  }) satisfies LandingDependencies;

const INPUT = { orchestrator: 'PROJ-1', run: 'run-1', title: 'API part', instance: 'https://mac' };

const look = (head: string): RunLook => ({
  state: 'handed-back',
  branch: 'PROJ-1-api',
  head,
  mark: 'handed-back',
});

test('a whole branch that arrives empty fails the hand-back rather than counting as no work', async () => {
  const { run, home, head, temp } = await repositories();

  const fetchBundle = async (_url: string, request: LinkedRunBundleRequest, dest: string) => {
    if (request.full) return false;

    await Bun.write(
      dest,
      await (await bundleReply(run, 'refs/heads/PROJ-1-api', false, temp)).arrayBuffer(),
    );

    return true;
  };

  expect(await landRemote(landing(home, temp, fetchBundle), INPUT, look(head))).toMatchObject({
    state: 'failed',
    note: "Its branch can't come here: It sent nothing for the whole branch.",
  });
});

test('a branch too large to take fails the hand-back; one slow to come keeps trying', async () => {
  const { home, head, temp } = await repositories();

  const tooLarge = async () => {
    throw new RequestError('invalid-request', 'The reply was too large to take.');
  };

  const away = async () => {
    throw new RequestError('unavailable', "The reply didn't arrive whole.");
  };

  expect(await landRemote(landing(home, temp, tooLarge), INPUT, look(head))).toMatchObject({
    state: 'failed',
    note: "Its branch can't come here: The reply was too large to take.",
  });
  expect(await landRemote(landing(home, temp, away), INPUT, look(head))).toMatchObject({
    state: 'working',
    note: expect.stringContaining('Visor keeps trying'),
  });
});

test("a branch Git can't write here for now keeps trying, and lands once it can", async () => {
  const { run, home, head, temp } = await repositories();
  const lock = join(home, '.git/refs/heads/PROJ-1-api-linked.lock');

  const fetchBundle = async (_url: string, request: LinkedRunBundleRequest, dest: string) => {
    const full = Boolean(request.full);

    await Bun.write(
      dest,
      await (await bundleReply(run, 'refs/heads/PROJ-1-api', full, temp)).arrayBuffer(),
    );

    return true;
  };

  const pass = () => landRemote(landing(home, temp, fetchBundle), INPUT, look(head));

  await Bun.write(lock, '');
  expect(await pass()).toMatchObject({
    state: 'working',
    note: expect.stringContaining('Visor keeps trying'),
  });

  await rm(lock);
  expect(await pass()).toMatchObject({ branch: 'PROJ-1-api-linked', landed: head });
});

test("a run that is moving isn't landed on each look: the move brings its branch once", async () => {
  const { home, head, temp } = await repositories();

  const moving = {
    ...RUN,
    move: { url: 'https://tower', name: 'Tower', line: 'api-moved', token: 'x' },
  };

  let fetched = 0;

  const fetchBundle = async () => {
    fetched += 1;

    return false;
  };

  const pass = () => landRemote(landing(home, temp, fetchBundle, moving), INPUT, look(head));

  expect(await pass()).toEqual(look(head));
  expect(await pass()).toEqual(look(head));
  expect(fetched).toBe(0);
  expect(git(home, 'branch', '--list', 'PROJ-1-*')).toBe('');
});

test('long names still make a branch name Visor takes, a new one each time', async () => {
  const { run, home, head, temp } = await repositories();
  const branch = `${'part-'.repeat(20)}api`;

  git(run, 'branch', branch);

  const fetchBundle = async (_url: string, request: LinkedRunBundleRequest, dest: string) => {
    const full = Boolean(request.full);

    await Bun.write(
      dest,
      await (await bundleReply(run, `refs/heads/${branch}`, full, temp)).arrayBuffer(),
    );

    return true;
  };

  const land = async (name: string) => {
    const long = { ...RUN, stem: 'split-'.repeat(10), instance: { url: 'https://mac', name } };

    const landed = await landRemote(landing(home, temp, fetchBundle, long), INPUT, {
      ...look(head),
      branch,
    });

    expect(landed).toMatchObject({ state: 'handed-back', landed: head });
    expect(landed.branch).toMatch(BRANCH_NAME);

    return landed.branch;
  };

  const studio = 'a studio with a long name '.repeat(3);
  const names = [await land(`${studio}one`), await land(`${studio}two`)];

  git(home, 'branch', '-f', names[0] ?? '', 'main');
  names.push(await land(`${studio}one`));
  expect(new Set(names).size).toBe(3);
});

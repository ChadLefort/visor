import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bundleReply, landBundle } from './run-bundle';

const cleanup: string[] = [];

afterEach(async () => {
  for (const folder of cleanup.splice(0)) await rm(folder, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    ['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', ...args],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());

  return ran.stdout.toString().trim();
};

// A repository with a commit on main, a clone of it as the orchestrator's, and a run's branch with
// a commit of its own on the first.
const repositories = async () => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-bundle-'));
  const run = join(folder, 'run');
  const home = join(folder, 'home');

  cleanup.push(folder);
  Bun.spawnSync(['mkdir', '-p', run]);
  git(run, 'init', '-q', '-b', 'main');
  await Bun.write(join(run, 'a.txt'), 'one\n');
  git(run, 'add', '.');
  git(run, 'commit', '-q', '-m', 'Start');
  git(folder, 'clone', '-q', run, home);
  git(run, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(run, 'a.txt'), 'two\n');
  git(run, 'commit', '-q', '-am', 'The API part');
  git(run, 'checkout', '-q', 'main');

  return { folder, run, home, head: git(run, 'rev-parse', 'PROJ-1-api') };
};

// The bundle a reply carries, saved where landing reads it.
const saved = async (folder: string, reply: Response, name = 'run.bundle') => {
  const file = join(folder, name);

  await Bun.write(file, await reply.arrayBuffer());

  return file;
};

test("a run's branch travels as a bundle and lands as a new branch under the orchestrator's key", async () => {
  const { folder, run, home, head } = await repositories();
  const file = await saved(folder, await bundleReply(run, 'PROJ-1-api', false));

  expect(
    await landBundle({ repository: home, file, branch: 'PROJ-1-api', local: 'PROJ-1-proj-1-api' }),
  ).toEqual({ landed: 'PROJ-1-proj-1-api' });
  expect(git(home, 'rev-parse', 'PROJ-1-proj-1-api')).toBe(head);

  // The same bundle again can't land on the branch it made.
  expect(
    await landBundle({ repository: home, file, branch: 'PROJ-1-api', local: 'PROJ-1-proj-1-api' }),
  ).toEqual({ refused: "PROJ-1-proj-1-api already exists here, so the bundle won't land on it." });
});

test('a bundle with another branch, onto the default branch, or with a base missing here is refused', async () => {
  const { folder, run, home } = await repositories();
  const file = await saved(folder, await bundleReply(run, 'PROJ-1-api', false));

  expect(
    await landBundle({ repository: home, file, branch: 'PROJ-1-web', local: 'PROJ-1-web' }),
  ).toEqual({ refused: "The bundle holds something other than the run's branch." });
  expect(
    await landBundle({ repository: home, file, branch: 'PROJ-1-api', local: 'main' }),
  ).toMatchObject({ refused: expect.stringContaining('main') });

  // A repository without the base the bundle was cut against asks for the whole history.
  const stranger = join(folder, 'stranger');

  Bun.spawnSync(['mkdir', '-p', stranger]);
  git(stranger, 'init', '-q', '-b', 'main');
  expect(
    await landBundle({ repository: stranger, file, branch: 'PROJ-1-api', local: 'PROJ-1-api' }),
  ).toEqual({ thin: true });

  const full = await saved(folder, await bundleReply(run, 'PROJ-1-api', true), 'full.bundle');

  expect(
    await landBundle({
      repository: stranger,
      file: full,
      branch: 'PROJ-1-api',
      local: 'PROJ-1-api',
    }),
  ).toEqual({ landed: 'PROJ-1-api' });
});

test('a branch with nothing past its base sends no bundle', async () => {
  const { run } = await repositories();

  git(run, 'branch', 'PROJ-1-empty', 'main');
  expect((await bundleReply(run, 'PROJ-1-empty', false)).status).toBe(204);
});

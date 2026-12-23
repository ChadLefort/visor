import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, readdir, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { bundleReply, fetchLanded } from './run-bundle';

const cleanup: string[] = [];

const locked: string[] = [];

afterEach(async () => {
  for (const directory of locked.splice(0)) await chmod(directory, 0o755);

  for (const directory of cleanup.splice(0)) await rm(directory, { recursive: true, force: true });
});

const git = (cwd: string, ...args: string[]) => {
  const ran = Bun.spawnSync(
    [
      'git',
      ...['user.name=Fixture', 'user.email=fixture@example.test'].flatMap((each) => ['-c', each]),
      ...['maintenance.auto=false', 'gc.auto=0'].flatMap((each) => ['-c', each]),
      ...args,
    ],
    { cwd },
  );

  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString());

  return ran.stdout.toString().trim();
};

const repositories = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-bundle-'));
  const run = join(directory, 'run');
  const home = join(directory, 'home');

  cleanup.push(directory);
  Bun.spawnSync(['mkdir', '-p', run]);
  git(run, 'init', '-q', '-b', 'main');
  await Bun.write(join(run, 'a.txt'), 'one\n');
  git(run, 'add', '.');
  git(run, 'commit', '-q', '-m', 'Start');
  git(directory, 'clone', '-q', run, home);
  git(run, 'checkout', '-q', '-b', 'PROJ-1-api');
  await Bun.write(join(run, 'a.txt'), 'two\n');
  git(run, 'commit', '-q', '-am', 'The API part');
  git(run, 'checkout', '-q', 'main');

  const temp = join(directory, 'transfers');

  Bun.spawnSync(['mkdir', '-p', temp]);

  return { folder: directory, run, home, temp, head: git(run, 'rev-parse', 'PROJ-1-api') };
};

const land = ({
  file,
  whole = file,
  ...landing
}: {
  repository: string;
  file: string;
  whole?: string;
  ref: string;
  local: string;
}) =>
  fetchLanded(
    async (_url, request, dest) => {
      await Bun.write(dest, Bun.file(request.full ? whole : file));

      return true;
    },
    'https://visor-tower.example.test',
    { origin: 'PROJ-1', run: 'PROJ-1-api', repository: 'github.com/acme/site' },
    { ...landing, temp: dirname(file) },
  );

const saved = async (directory: string, reply: Response, name = 'run.bundle') => {
  const file = join(directory, name);

  await Bun.write(file, await reply.arrayBuffer());

  return file;
};

test("a run's branch travels as a bundle and lands as a new branch under the orchestrator's key", async () => {
  const { folder: directory, run, home, head, temp } = await repositories();
  const file = await saved(directory, await bundleReply(run, 'refs/heads/PROJ-1-api', false, temp));

  expect(
    await land({
      repository: home,
      file,
      ref: 'refs/heads/PROJ-1-api',
      local: 'PROJ-1-proj-1-api',
    }),
  ).toEqual({ landed: 'PROJ-1-proj-1-api' });
  expect(git(home, 'rev-parse', 'PROJ-1-proj-1-api')).toBe(head);

  expect(
    await land({
      repository: home,
      file,
      ref: 'refs/heads/PROJ-1-api',
      local: 'PROJ-1-proj-1-api',
    }),
  ).toEqual({ landed: 'PROJ-1-proj-1-api' });

  git(home, 'branch', '-q', 'PROJ-1-other', 'main');
  expect(
    await land({
      repository: home,
      file,
      ref: 'refs/heads/PROJ-1-api',
      local: 'PROJ-1-other',
    }),
  ).toEqual({ refused: "PROJ-1-other already exists here, so the bundle won't land on it." });
  expect(git(home, 'rev-parse', 'PROJ-1-other')).toBe(git(home, 'rev-parse', 'main'));
});

test('a bundle with another branch, onto the default branch, or with a base missing here is refused', async () => {
  const { folder: directory, run, home, temp } = await repositories();
  const file = await saved(directory, await bundleReply(run, 'refs/heads/PROJ-1-api', false, temp));

  expect(
    await land({ repository: home, file, ref: 'refs/heads/PROJ-1-web', local: 'PROJ-1-web' }),
  ).toEqual({ refused: "The bundle holds something other than the run's branch." });
  expect(
    await land({ repository: home, file, ref: 'refs/heads/PROJ-1-api', local: 'main' }),
  ).toMatchObject({ refused: expect.stringContaining('main') });

  const stranger = join(directory, 'stranger');

  Bun.spawnSync(['mkdir', '-p', stranger]);
  git(stranger, 'init', '-q', '-b', 'main');
  expect(
    await land({
      repository: stranger,
      file,
      ref: 'refs/heads/PROJ-1-api',
      local: 'PROJ-1-api',
    }),
  ).toEqual({ thin: true });

  const full = await saved(
    directory,
    await bundleReply(run, 'refs/heads/PROJ-1-api', true, temp),
    'full.bundle',
  );

  expect(
    await land({
      repository: stranger,
      file,
      whole: full,
      ref: 'refs/heads/PROJ-1-api',
      local: 'PROJ-1-api',
    }),
  ).toEqual({ landed: 'PROJ-1-api' });
});

test('a branch with nothing past its base sends no bundle', async () => {
  const { run, temp } = await repositories();

  git(run, 'branch', 'PROJ-1-empty', 'main');
  expect((await bundleReply(run, 'refs/heads/PROJ-1-empty', false, temp)).status).toBe(204);
});

test("a bundle never lands on the branch origin's HEAD names, even one not checked out here", async () => {
  const { folder: directory, run, home, temp } = await repositories();

  // Origin's default is trunk, which this checkout has no local branch of yet.
  git(home, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/trunk');

  const file = await saved(directory, await bundleReply(run, 'refs/heads/PROJ-1-api', false, temp));

  expect(
    await land({ repository: home, file, ref: 'refs/heads/PROJ-1-api', local: 'trunk' }),
  ).toEqual({ refused: "trunk is the default branch, which a run's work never lands on." });
});

const bundleDirectories = async (temp: string) =>
  (await readdir(temp)).filter((name) => name.startsWith('visor-run-bundle-'));

test('a transfer cut short leaves no bundle behind', async () => {
  const { run, temp } = await repositories();
  const before = await bundleDirectories(temp);
  const reply = await bundleReply(run, 'refs/heads/PROJ-1-api', true, temp);

  expect((await bundleDirectories(temp)).length).toBe(before.length + 1);

  await reply.body?.cancel();
  expect(await bundleDirectories(temp)).toEqual(before);
});

test("a bundle Git can't make is an error, never an empty branch", async () => {
  const { run, temp } = await repositories();
  const blob = git(run, 'rev-parse', 'PROJ-1-api:a.txt');

  await rm(join(run, '.git/objects', blob.slice(0, 2), blob.slice(2)));

  for (const full of [false, true]) {
    const reply = await bundleReply(run, 'refs/heads/PROJ-1-api', full, temp);

    expect(reply.status).toBe(500);
  }
});

test("a bundle with a malformed object fails Git's checks and lands nothing", async () => {
  const { folder: directory, run, home, temp } = await repositories();
  const tree = git(run, 'rev-parse', 'main^{tree}');
  const parent = git(run, 'rev-parse', 'main');
  const commit = join(directory, 'bad-commit');

  // A commit whose author has no email, which fsck refuses and a plain fetch would take.
  await Bun.write(
    commit,
    `tree ${tree}\nparent ${parent}\nauthor Nobody 1700000000 +0000\ncommitter Nobody 1700000000 +0000\n\nBad\n`,
  );

  const bad = git(run, 'hash-object', '-t', 'commit', '-w', '--literally', commit);

  git(run, 'update-ref', 'refs/heads/PROJ-1-bad', bad);

  const file = await saved(directory, await bundleReply(run, 'refs/heads/PROJ-1-bad', false, temp));

  expect(
    await land({ repository: home, file, ref: 'refs/heads/PROJ-1-bad', local: 'PROJ-1-bad' }),
  ).toEqual({ refused: "The run's branch didn't pass Git's checks." });
  expect(() => git(home, 'rev-parse', '--verify', 'PROJ-1-bad')).toThrow();
});

test("an old transfer directory that won't go never stops a branch being sent", async () => {
  const { run, temp } = await repositories();
  const stale = join(temp, 'visor-run-bundle-old');
  const stuck = join(stale, 'stuck');

  await mkdir(stuck, { recursive: true });
  await Bun.write(join(stuck, 'run.bundle'), 'partial');
  await chmod(stuck, 0o555);
  locked.push(stuck);
  await utimes(stale, new Date(0), new Date(0));

  const reply = await bundleReply(run, 'refs/heads/PROJ-1-api', false, temp);

  expect(reply.status).toBe(200);
  expect(await readdir(temp)).toContain('visor-run-bundle-old');
  await reply.body?.cancel();
});

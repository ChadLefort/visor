import { expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { chmod, lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { SessionManager } from '@earendil-works/pi-coding-agent';

import { createPiForkActions } from './actions';
import { openPiForkArtifacts } from './artifacts';
import { sha256 } from './context';
import { forkFixture } from './pi-handoff.fixture';

type ForkFixture = Awaited<ReturnType<typeof forkFixture>>;

const openResume = async (fixture: ForkFixture) => {
  const artifact = await fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id);
  const command = await fixture.artifacts.command('owner', 'PROJ-42', fixture.fork.id);
  const runnable = join(dirname(artifact.sessionPath), 'resume.jsonl');

  const actions = createPiForkActions({
    artifacts: fixture.artifacts,
    capture: async () => {
      throw new Error('Reading an existing export must not recapture.');
    },
  });

  const download = await actions.download('owner', 'PROJ-42', fixture.fork.id);

  return { artifact, command, runnable, actions, download };
};

type Resume = Awaited<ReturnType<typeof openResume>>;

const expectSeparateResumeCopy = async (
  fixture: ForkFixture,
  { artifact, command, runnable, download }: Resume,
) => {
  expect(await readFile(runnable, 'utf8')).toBe(download.jsonl);
  expect(download.jsonl).toBe(artifact.jsonl);
  expect(command.contextOnly).toBe(true);
  expect(command.cwd).toBe(join(dirname(artifact.sessionPath), 'context'));
  expect(command.command).not.toContain(fixture.cwd);
  expect((await lstat(command.cwd)).mode & 0o777).toBe(0o700);
  expect((await lstat(runnable)).mode & 0o777).toBe(0o600);

  const snapshotStat = await lstat(artifact.sessionPath);
  const resumeStat = await lstat(runnable);

  expect([resumeStat.dev, resumeStat.ino]).not.toEqual([snapshotStat.dev, snapshotStat.ino]);
  expect(snapshotStat.nlink).toBe(1);
  expect(resumeStat.nlink).toBe(1);
};

const expectIndependentResumeEdits = async (
  fixture: ForkFixture,
  { artifact, command, runnable, actions, download }: Resume,
) => {
  const manager = SessionManager.open(runnable, join(fixture.root, 'sdk-sessions'));

  expect(manager.getCwd()).toBe(command.cwd);
  manager.appendMessage({ role: 'user', content: 'Independent Pi edit', timestamp: 4000 });
  expect(manager.buildSessionContext().messages.at(-1)).toMatchObject({
    content: 'Independent Pi edit',
  });
  expect((await fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id)).jsonl).toBe(
    artifact.jsonl,
  );
  expect(await actions.download('owner', 'PROJ-42', fixture.fork.id)).toEqual(download);
  expect(Buffer.byteLength(download.jsonl)).toBe(fixture.fork.bytes);
  expect(sha256(download.jsonl)).toBe(fixture.fork.sha256);

  const reopened = await openPiForkArtifacts({
    root: fixture.artifactsRoot,
    forbiddenRoots: [fixture.cwd, fixture.bundle],
  });

  expect(await reopened.command('owner', 'PROJ-42', fixture.fork.id)).toEqual(command);
  expect(
    await reopened.create(
      'owner',
      'PROJ-42',
      { requestId: 'fork-1', checkpointId: fixture.source.checkpointId },
      async () => {
        throw new Error('A resumed export must not recapture or overwrite its mutable copy.');
      },
    ),
  ).toEqual(fixture.fork);
  expect(
    SessionManager.open(runnable, join(fixture.root, 'sdk-sessions'))
      .buildSessionContext()
      .messages.at(-1),
  ).toMatchObject({ content: 'Independent Pi edit' });
};

const expectResumeRefusals = async (
  fixture: ForkFixture,
  { artifact, runnable, actions, download }: Resume,
) => {
  await expect(
    fixture.artifacts.command('another-owner', 'PROJ-42', fixture.fork.id),
  ).rejects.toThrow('belong');
  await expect(fixture.artifacts.command('owner', 'PROJ-43', fixture.fork.id)).rejects.toThrow(
    'belong',
  );
  await chmod(runnable, 0o644);
  await expect(fixture.artifacts.command('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow(
    'private',
  );
  expect(await actions.download('owner', 'PROJ-42', fixture.fork.id)).toEqual(download);
  await rm(runnable);
  expect(await actions.download('owner', 'PROJ-42', fixture.fork.id)).toEqual(download);
  await expect(fixture.artifacts.command('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow();
  await symlink(artifact.sessionPath, runnable);
  await expect(fixture.artifacts.command('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow(
    'private',
  );
};

const runResumeCommand = (fixture: ForkFixture, command: string) =>
  promisify(execFile)('/bin/sh', ['-c', `pi() { printf '%s\\0' "$PWD" "$#" "$@"; }\n${command}`], {
    cwd: fixture.root,
    env: { PATH: '/usr/bin:/bin', HOME: fixture.root, USERPROFILE: fixture.root },
    timeout: 5000,
  });

it('provides a quoted context-only resume command without sharing the mutable session with downloads', async () => {
  const fixture = await forkFixture();

  try {
    const resume = await openResume(fixture);

    await expectSeparateResumeCopy(fixture, resume);
    await expectIndependentResumeEdits(fixture, resume);
    await expectResumeRefusals(fixture, resume);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('round-trips hostile paths through a shell into an empty private context directory without launching Pi', async () => {
  const fixture = await forkFixture();

  try {
    await writeFile(join(fixture.cwd, 'AGENTS.md'), 'Checkout-only instructions');
    await mkdir(join(fixture.cwd, '.pi'), { mode: 0o700 });
    await writeFile(join(fixture.cwd, '.pi', 'settings.json'), '{"fixture":true}');

    const artifacts = await openPiForkArtifacts({
      root: join(fixture.root, 'private \'";$(printf injected)`printf injected` *?[x]\nartifacts'),
      forbiddenRoots: [fixture.cwd, fixture.bundle],
    });

    const fork = await artifacts.create(
      'owner',
      'PROJ-42',
      { requestId: 'shell-round-trip', checkpointId: fixture.source.checkpointId },
      async () => fixture.source,
    );

    const command = await artifacts.command('owner', 'PROJ-42', fork.id);
    const artifact = await artifacts.read('owner', 'PROJ-42', fork.id);
    const runnable = join(dirname(artifact.sessionPath), 'resume.jsonl');

    expect(await readdir(command.cwd)).toEqual([]);

    for (const path of [artifacts.captureCwd, dirname(command.cwd), command.cwd]) {
      const stat = await lstat(path);

      expect(stat.isDirectory()).toBe(true);
      expect(stat.mode & 0o777).toBe(0o700);

      if (process.getuid) expect(stat.uid).toBe(process.getuid());
    }

    const { stdout, stderr } = await runResumeCommand(fixture, command.command);

    expect(stderr).toBe('');
    expect(stdout.split('\0')).toEqual([command.cwd, '2', '--session', runnable, '']);
    expect(await readdir(command.cwd)).toEqual([]);
    expect((await readdir(fixture.cwd)).sort()).toEqual(['.pi', 'AGENTS.md']);
    expect(await readFile(join(fixture.cwd, 'AGENTS.md'), 'utf8')).toBe(
      'Checkout-only instructions',
    );
    expect(await readFile(join(fixture.cwd, '.pi', 'settings.json'), 'utf8')).toBe(
      '{"fixture":true}',
    );
    expect(SessionManager.open(runnable, join(fixture.root, 'sdk-sessions')).getCwd()).toBe(
      command.cwd,
    );
    await chmod(command.cwd, 0o755);
    await expect(artifacts.command('owner', 'PROJ-42', fork.id)).rejects.toThrow('private');
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('keeps private artifacts outside checkouts, deduplicates requests and refuses changed payloads', async () => {
  const fixture = await forkFixture();

  try {
    const input = { requestId: 'same-request', checkpointId: fixture.source.checkpointId };
    let captures = 0;

    const capture = async () => {
      captures++;

      return fixture.source;
    };

    const [first, second] = await Promise.all([
      fixture.artifacts.create('owner', 'PROJ-42', input, capture),
      fixture.artifacts.create('owner', 'PROJ-42', input, capture),
    ]);

    expect(first).toEqual(second);
    expect(captures).toBe(1);

    const reopened = await openPiForkArtifacts({
      root: fixture.artifactsRoot,
      forbiddenRoots: [fixture.bundle, fixture.cwd],
    });

    expect(
      await reopened.create('owner', 'PROJ-42', input, async () => {
        throw new Error('must not capture again');
      }),
    ).toEqual(first);
    await expect(
      reopened.create('owner', 'PROJ-42', { ...input, checkpointId: 'changed' }, capture),
    ).rejects.toThrow('different checkpoint');

    const artifact = await reopened.read('owner', 'PROJ-42', first.id);

    expect((await lstat(fixture.artifactsRoot)).mode & 0o777).toBe(0o700);
    expect((await lstat(artifact.sessionPath)).mode & 0o777).toBe(0o600);
    await expect(reopened.read('another-owner', 'PROJ-42', first.id)).rejects.toThrow('belong');
    await expect(reopened.read('owner', 'PROJ-42', '../../escape')).rejects.toThrow('identity');
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('does not replay incomplete exports, accepts no stale checkpoint and detects artifact mutation', async () => {
  const fixture = await forkFixture();

  try {
    const request = { requestId: 'stale-request', checkpointId: 'old-checkpoint' };

    await expect(
      fixture.artifacts.create('owner', 'PROJ-42', request, async () => fixture.source),
    ).rejects.toThrow('conversation changed');
    await expect(
      fixture.artifacts.create('owner', 'PROJ-42', request, async () => fixture.source),
    ).rejects.toThrow('conversation changed');

    const artifact = await fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id);

    await writeFile(artifact.sessionPath, 'tampered', { mode: 0o600 });
    await expect(fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow(
      'integrity',
    );
    await chmod(artifact.sessionPath, 0o644);
    await expect(fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow(
      'private',
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('rejects storage inside checkout aliases and symlinked or shared storage roots', async () => {
  const fixture = await forkFixture();

  try {
    const alias = join(fixture.root, 'checkout-alias');

    await symlink(fixture.cwd, alias);
    await expect(
      openPiForkArtifacts({
        root: join(alias, 'artifacts'),
        forbiddenRoots: [fixture.cwd, fixture.bundle],
      }),
    ).rejects.toThrow('outside checkouts');

    const rootAlias = join(fixture.root, 'artifact-alias');

    await symlink(fixture.artifactsRoot, rootAlias);
    await expect(
      openPiForkArtifacts({ root: rootAlias, forbiddenRoots: [fixture.bundle] }),
    ).rejects.toThrow('private');

    const shared = join(fixture.root, 'shared');

    await mkdir(shared, { mode: 0o755 });
    await expect(
      openPiForkArtifacts({ root: shared, forbiddenRoots: [fixture.bundle] }),
    ).rejects.toThrow('private');

    const artifact = await fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id);

    await rm(artifact.sessionPath);
    await symlink(join(fixture.root, 'missing'), artifact.sessionPath);
    await expect(fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow(
      'private',
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

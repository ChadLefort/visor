import { expect, it } from 'bun:test';
import { execFile } from 'node:child_process';
import { chmod, lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

import { SessionManager } from '@earendil-works/pi-coding-agent';

import { openPiForkArtifacts } from './artifacts';
import { forkFixture } from './pi-handoff.fixture';

type ForkFixture = Awaited<ReturnType<typeof forkFixture>>;

const filesOf = (root: string, id: string) => ({
  session: join(root, id, 'session.jsonl'),
  resume: join(root, id, 'resume.jsonl'),
  context: join(root, id, 'context'),
});

const runResumeCommand = (fixture: ForkFixture, command: string) =>
  promisify(execFile)('/bin/sh', ['-c', `pi() { printf '%s\\0' "$PWD" "$#" "$@"; }\n${command}`], {
    cwd: fixture.root,
    env: { PATH: '/usr/bin:/bin', HOME: fixture.root, USERPROFILE: fixture.root },
    timeout: 5000,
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

    const { id, command } = await artifacts.create('owner', 'PROJ-42', fixture.source);
    const { context, resume } = filesOf(artifacts.root, id);

    expect(await readdir(context)).toEqual([]);

    for (const path of [artifacts.root, dirname(context), context]) {
      const stat = await lstat(path);

      expect(stat.isDirectory()).toBe(true);
      expect(stat.mode & 0o777).toBe(0o700);

      if (process.getuid) expect(stat.uid).toBe(process.getuid());
    }

    const { stdout, stderr } = await runResumeCommand(fixture, command);

    expect(stderr).toBe('');
    expect(stdout.split('\0')).toEqual([context, '2', '--session', resume, '']);
    expect(await readdir(context)).toEqual([]);
    expect((await readdir(fixture.cwd)).sort()).toEqual(['.pi', 'AGENTS.md']);
    expect(await readFile(join(fixture.cwd, 'AGENTS.md'), 'utf8')).toBe(
      'Checkout-only instructions',
    );
    expect(await readFile(join(fixture.cwd, '.pi', 'settings.json'), 'utf8')).toBe(
      '{"fixture":true}',
    );
    expect(SessionManager.open(resume, join(fixture.root, 'sdk-sessions')).getCwd()).toBe(context);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('keeps the download as it was while Pi writes to its own copy', async () => {
  const fixture = await forkFixture();

  try {
    const { artifacts, fork } = fixture;
    const { session, resume, context } = filesOf(fixture.artifactsRoot, fork.id);
    const jsonl = await artifacts.read('owner', 'PROJ-42', fork.id);

    expect(await readFile(resume, 'utf8')).toBe(jsonl);
    expect(fork.command).not.toContain(fixture.cwd);

    for (const path of [session, resume]) {
      const stat = await lstat(path);

      expect(stat.mode & 0o777).toBe(0o600);
      expect(stat.nlink).toBe(1);
    }

    const manager = SessionManager.open(resume, join(fixture.root, 'sdk-sessions'));

    expect(manager.getCwd()).toBe(context);
    manager.appendMessage({ role: 'user', content: 'Independent Pi edit', timestamp: 4000 });
    expect(await readFile(resume, 'utf8')).toContain('Independent Pi edit');
    expect(await artifacts.read('owner', 'PROJ-42', fork.id)).toBe(jsonl);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('makes a separate copy each time and leaves nothing behind when it refuses one', async () => {
  const fixture = await forkFixture();

  try {
    const { artifacts, source, fork } = fixture;
    const again = await artifacts.create('owner', 'PROJ-42', source);

    expect(again.id).not.toBe(fork.id);
    await expect(artifacts.create('owner', 'PROJ-42', { ...source, messages: [] })).rejects.toThrow(
      'no model context',
    );
    expect((await readdir(fixture.artifactsRoot)).sort()).toEqual([fork.id, again.id].sort());
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

it('gives a session only to its owner and ticket, and only while it is private and unchanged', async () => {
  const fixture = await forkFixture();

  try {
    const { artifacts, fork } = fixture;
    const { session } = filesOf(fixture.artifactsRoot, fork.id);

    await expect(artifacts.read('another-owner', 'PROJ-42', fork.id)).rejects.toThrow('belong');
    await expect(artifacts.read('owner', 'PROJ-43', fork.id)).rejects.toThrow('belong');
    await expect(artifacts.read('owner', 'PROJ-42', '../../escape')).rejects.toThrow('identity');

    await writeFile(session, 'tampered', { mode: 0o600 });
    await expect(artifacts.read('owner', 'PROJ-42', fork.id)).rejects.toThrow('integrity');
    await chmod(session, 0o644);
    await expect(artifacts.read('owner', 'PROJ-42', fork.id)).rejects.toThrow('private');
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

    const { session } = filesOf(fixture.artifactsRoot, fixture.fork.id);

    await rm(session);
    await symlink(join(fixture.root, 'missing'), session);
    await expect(fixture.artifacts.read('owner', 'PROJ-42', fixture.fork.id)).rejects.toThrow(
      'private',
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

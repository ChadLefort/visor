import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { execa } from 'execa';

import type { ManagedProvider } from '../provider';
import { start, status, stop } from './services';
import { prepare } from './worktree';

let root: string;

let sourceRepo: string;

let worktrees: string;

let configHome: string | undefined;

const git = (cwd: string, ...args: string[]) => execa('git', args, { cwd });

// A real HTTP server on $PORT, or one that exits at once.
const server = (
  service: string,
  code = 'require("http").createServer((_, r) => r.end("ok")).listen(+process.env.PORT, "127.0.0.1")',
) => ({
  service,
  command: process.execPath,
  args: ['-e', code],
});

// Listens only after a second, so a second allocation runs while the first port is still unbound.
const slowServer = (service: string) =>
  server(
    service,
    'setTimeout(() => require("http").createServer((_, r) => r.end("ok")).listen(+process.env.PORT, "127.0.0.1"), 1000)',
  );

const provider = (launch = server): ManagedProvider => ({
  name: 'test',
  services: [
    { id: 'api', kind: 'api', dependencies: [], setupFiles: [] },
    { id: 'web', kind: 'client', dependencies: ['api'], setupFiles: ['web/.env'] },
  ],
  launches: (_workspace, endpoints) => endpoints.map(({ service }) => launch(service)),
});

// This test process as a live reservation owner.
const self = async () => ({
  pid: process.pid,
  started: (await execa('ps', ['-o', 'lstart=', '-p', String(process.pid)])).stdout.trim(),
});

const reservationsFile = () => join(root, 'config', 'visor', 'managed-ports.json');

const reservations = async () =>
  (
    JSON.parse(await readFile(reservationsFile(), 'utf8')) as {
      reservations: { workspace: string; ports: number[] }[];
    }
  ).reservations;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'managed-'));
  configHome = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = join(root, 'config');
  sourceRepo = join(root, 'repo');
  worktrees = join(root, 'worktrees');
  await execa('mkdir', ['-p', join(sourceRepo, 'web')]);
  await git(sourceRepo, 'init', '-q', '-b', 'main');
  await writeFile(join(sourceRepo, 'README.md'), 'hi\n');
  await writeFile(join(sourceRepo, '.gitignore'), '.env\nweb/.env\n');
  await git(sourceRepo, 'add', '.');
  await git(sourceRepo, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init');
  await writeFile(join(sourceRepo, '.env'), 'SECRET=1\n');
  await writeFile(join(sourceRepo, 'web/.env'), 'WEB=1\n');
});

afterEach(async () => {
  await stop(join(worktrees, 'item-1')).catch(() => {});
  await stop(join(worktrees, 'item-2')).catch(() => {});
  await rm(root, { recursive: true, force: true });

  if (configHome === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = configHome;
});

const input = { root: '', name: 'item-1', branch: 'PROJ-1-fix', setupFiles: ['.env', 'AGENTS.md'] };

describe('prepare', () => {
  it('creates the worktree from main, copies existing setup files and reuses it after', async () => {
    const first = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    expect(first).toMatchObject({
      branch: 'PROJ-1-fix',
      created: true,
      copied: ['.env', 'web/.env'],
    });
    expect((await git(first.workspace, 'branch', '--show-current')).stdout).toBe('PROJ-1-fix');
    expect(first.baseCommit).toBe((await git(sourceRepo, 'rev-parse', 'main')).stdout);
    expect(await readFile(join(first.workspace, 'web/.env'), 'utf8')).toBe('WEB=1\n');

    await writeFile(join(first.workspace, '.env'), 'SECRET=edited\n');

    const again = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    expect(again).toMatchObject({ created: false, copied: [] });
    expect(await readFile(join(first.workspace, '.env'), 'utf8')).toBe('SECRET=edited\n');
  });

  it('copies nested API runtime and test env files on creation and backfills missing files without overwriting', async () => {
    const api = provider();
    const files = ['apps/api/.env.local', 'apps/api/.env.test', 'packages/db/.env.test'] as const;

    api.services[0] = {
      id: 'api',
      kind: 'api',
      dependencies: [],
      setupFiles: [...files, 'apps/api/.env'],
    };
    await mkdir(join(sourceRepo, 'apps/api'), { recursive: true });
    await mkdir(join(sourceRepo, 'packages/db'), { recursive: true });

    for (const file of files) {
      await writeFile(
        join(sourceRepo, file),
        file.endsWith('.env.test') ? 'APP_DATABASE_NAME=\n' : 'API=local\n',
      );
    }

    const first = await prepare(api, { ...input, sourceRepo, root: worktrees });

    expect(first.copied).toEqual(['.env', ...files, 'web/.env']);
    expect(await readFile(join(first.workspace, files[1]), 'utf8')).toBe('APP_DATABASE_NAME=\n');
    expect(await readFile(join(first.workspace, files[2]), 'utf8')).toBe('APP_DATABASE_NAME=\n');

    await rm(join(first.workspace, files[1]));
    await writeFile(join(first.workspace, files[0]), 'API=worktree\n');

    const again = await prepare(api, { ...input, sourceRepo, root: worktrees });

    expect(again).toMatchObject({ created: false, copied: [files[1]] });
    expect(await readFile(join(first.workspace, files[1]), 'utf8')).toBe('APP_DATABASE_NAME=\n');
    expect(await readFile(join(first.workspace, files[0]), 'utf8')).toBe('API=worktree\n');
  });

  it('refuses a worktree on another branch and setup files outside the repository', async () => {
    await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    await expect(
      prepare(provider(), { ...input, sourceRepo, root: worktrees, branch: 'PROJ-2' }),
    ).rejects.toThrow('different branch');
    await expect(
      prepare(provider(), {
        ...input,
        sourceRepo,
        root: worktrees,
        name: 'item-2',
        setupFiles: ['../x'],
      }),
    ).rejects.toThrow('inside the repository');
  });
});

// Ports below Linux's ephemeral range (32768 up), so another test's outgoing connection can't hold one.
describe('services', () => {
  it('starts dependencies first, reuses running services and stops them', async () => {
    const { workspace } = await prepare(provider(), { ...input, sourceRepo, root: worktrees });
    const range = { min: 31000, max: 31100 };
    const started = await start(provider(), { workspace, services: ['web'], portRange: range });

    expect(started.services.map((service) => service.service)).toEqual(['api', 'web']);
    expect(await (await fetch(started.services[1]?.origin ?? '')).text()).toBe('ok');
    expect(await status(workspace)).toEqual({ running: true, services: started.services });
    expect(await start(provider(), { workspace, services: ['web'], portRange: range })).toEqual(
      started,
    );

    expect(await stop(workspace)).toEqual({ stopped: 2 });
    expect(await status(workspace)).toEqual({ running: false, services: [] });
  });

  it('reports a service that exits before listening, with its log', async () => {
    const { workspace } = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    const crashing = provider((service) =>
      server(service, 'console.error("boom"); process.exit(1)'),
    );

    await expect(start(crashing, { workspace, services: ['api'] })).rejects.toThrow(
      /api exited before it was ready:\s+boom/,
    );
    expect((await status(workspace)).running).toBe(false);
  });

  it('leaves a recorded PID alone once it belongs to another process', async () => {
    const { workspace } = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    const bystander = execa(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
    });

    const gitDir = (await git(workspace, 'rev-parse', '--absolute-git-dir')).stdout;

    const service = {
      service: 'api',
      port: 31200,
      origin: 'http://127.0.0.1:31200',
      pid: bystander.pid,
    };

    // As after a reboot: the PID was reused, so its start time no longer matches.
    await writeFile(
      join(gitDir, 'managed.json'),
      JSON.stringify({ services: [{ ...service, started: 'Thu Jan  1 00:00:00 1970' }] }),
    );

    try {
      expect(await status(workspace)).toEqual({ running: false, services: [] });
      await stop(workspace);
      expect(() => process.kill(bystander.pid ?? 0, 0)).not.toThrow();
    } finally {
      bystander.kill('SIGKILL');
      await bystander.catch(() => {});
    }
  });

  it('gives items starting together different ports and releases them on stop', async () => {
    const first = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    const second = await prepare(provider(), {
      ...input,
      sourceRepo,
      root: worktrees,
      name: 'item-2',
      branch: 'PROJ-2',
    });

    const slow = provider(slowServer);
    const range = { min: 31300, max: 31310 };

    const [a, b] = await Promise.all([
      start(slow, { workspace: first.workspace, services: ['api'], portRange: range }),
      start(slow, { workspace: second.workspace, services: ['api'], portRange: range }),
    ]);

    const portA = a.services[0]?.port;
    const portB = b.services[0]?.port;

    expect(portA).not.toBe(portB);
    expect(await reservations()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ workspace: first.workspace, ports: [portA] }),
        expect.objectContaining({ workspace: second.workspace, ports: [portB] }),
      ]),
    );

    await stop(first.workspace);

    expect(await reservations()).toEqual([
      expect.objectContaining({ workspace: second.workspace, ports: [portB] }),
    ]);
  });

  it('skips a reserved port that nothing listens on yet', async () => {
    const first = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    const second = await prepare(provider(), {
      ...input,
      sourceRepo,
      root: worktrees,
      name: 'item-2',
      branch: 'PROJ-2',
    });

    const owner = await self();

    await execa('mkdir', ['-p', join(root, 'config', 'visor')]);
    await writeFile(
      reservationsFile(),
      JSON.stringify({
        reservations: [{ workspace: second.workspace, ports: [31320], owners: [owner] }],
      }),
    );

    const started = await start(provider(), {
      workspace: first.workspace,
      services: ['api'],
      portRange: { min: 31320, max: 31330 },
    });

    expect(started.services[0]?.port).toBe(31321);
  });

  it('treats reservations of removed worktrees and exited owners as stale', async () => {
    const { workspace } = await prepare(provider(), { ...input, sourceRepo, root: worktrees });
    const owner = await self();
    const exited = { pid: process.pid, started: 'Thu Jan  1 00:00:00 1970' };

    await execa('mkdir', ['-p', join(root, 'config', 'visor')]);
    await writeFile(
      reservationsFile(),
      JSON.stringify({
        reservations: [
          { workspace: join(worktrees, 'gone'), ports: [31340], owners: [owner] },
          { workspace: sourceRepo, ports: [31341], owners: [exited] },
        ],
      }),
    );

    const started = await start(provider(), {
      workspace,
      services: ['web'],
      portRange: { min: 31340, max: 31350 },
    });

    expect(started.services.map((service) => service.port)).toEqual([31340, 31341]);
    expect(await reservations()).toEqual([
      expect.objectContaining({ workspace, ports: [31340, 31341] }),
    ]);
  });

  it('rejects unknown services', async () => {
    const { workspace } = await prepare(provider(), { ...input, sourceRepo, root: worktrees });

    await expect(start(provider(), { workspace, services: ['db'] })).rejects.toThrow(
      'Unknown service: db',
    );
  });
});

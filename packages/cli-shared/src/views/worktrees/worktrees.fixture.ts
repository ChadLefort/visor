import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { managedClient } from '@visor/cli-shared/managed/client';
import type { ManagedRunner } from '@visor/cli-shared/managed/client';
import type { DockerRun } from '@visor/cli-shared/managed/docker/run';
import { saveRouting, writeRoutes } from '@visor/cli-shared/managed/proxy/proxy';
import type { OnStep } from '@visor/cli-shared/managed/vms/vm-workspace';
import { workspaceFiles } from '@visor/cli-shared/managed/workspace-files';
import { readProcessOwner } from '@visor/cli-shared/process/process-owner';
import type { ManagedEndpoint } from '@visor/shared/cli/managed-services';
import { execa } from 'execa';
import { z } from 'zod';

const GIT_SETTINGS = [
  'core.hooksPath=/dev/null',
  'commit.gpgsign=false',
  'user.name=Test',
  'user.email=test@example.com',
];

// oxlint-disable-next-line visor/comments -- the owner's git config can sign commits or run hooks
// The owner's hooks, signing and identity stay out of the throwaway repository.
export const git = (cwd: string, ...args: string[]) =>
  execa('git', [...GIT_SETTINGS.flatMap((setting) => ['-c', setting]), ...args], { cwd });

const endpoint = (host: string, service: string, port: number): ManagedEndpoint => ({
  service,
  port,
  origin: `http://${host}.${service}.shop.localhost`,
});

const buildRepository = async (directory: string) => {
  const repo = join(directory, 'shop');
  const root = join(directory, 'shop.worktrees');

  await mkdir(repo);
  await git(repo, 'init', '--quiet', '--initial-branch=main');
  await writeFile(join(repo, 'README.md'), 'fixture\n');
  await git(repo, 'add', '.');
  await git(repo, 'commit', '--quiet', '-m', 'init');
  await git(repo, 'branch', 'spare');

  for (const name of ['hosted', 'box', 'fresh', 'side']) {
    await git(repo, 'worktree', 'add', '--quiet', '-b', name, join(root, name));
  }

  const hosted = await saveRouting(join(root, 'hosted'), 'ap-1');

  await saveRouting(join(root, 'box'), 'ap-2');

  const side = await saveRouting(join(root, 'side'), 'ap-3');

  await mkdir(join(root, 'hosted', 'node_modules', 'astro'), { recursive: true });
  await mkdir(join(root, 'side', 'node_modules', 'astro'), { recursive: true });
  await writeFile(join(root, 'hosted', '.gitignore'), 'node_modules\n.gitignore\n');
  await writeFile(
    (await workspaceFiles(hosted.workspace)).serviceLog('api'),
    'listening on 3001\n',
  );
  await writeRoutes(hosted, [endpoint('ap-1', 'api', 3001)]);

  await writeRoutes(side, [endpoint('ap-3', 'app', 3300)], {
    owner: await readProcessOwner(process.pid),
  });

  await writeRoutes(
    { key: 'f'.repeat(20), host: 'gone', repo: 'shop', workspace: join(root, 'deleted') },
    [endpoint('gone', 'api', 3999)],
  );

  return { repo, root };
};

type VmKind = 'own' | 'copy' | 'shared' | 'unfinished';

const RECORDS: Record<VmKind, (worktree: string, root: string) => object> = {
  own: (folder) => ({ folder }),
  copy: (folder) => ({ folder }),
  shared: (_, folder) => ({ folder }),
  unfinished: (folder) => ({ folder, unfinished: { clone: false } }),
};

const lock = async (worktree: string, flag: 'uchg' | 'nouchg') => {
  if (process.platform === 'darwin') await execa('chflags', [flag, join(worktree, '.git')]);
};

const runsInVm = async (worktree: string, root: string, kind: VmKind) => {
  const { vm } = await workspaceFiles(worktree);

  await writeFile(vm, JSON.stringify(RECORDS[kind](worktree, root)));
};

const PrepareSchema = z.object({ root: z.string(), name: z.string(), branch: z.string() });

const InputSchema = z.object({
  workspace: z.string().default(''),
  services: z.array(z.string()).optional(),
});

type WorktreesFixture = {
  docker?: boolean;
  proxy?: string;
  failStart?: string;
  offered?: readonly string[];
  vms?: Record<string, VmKind>;
  prepareVm?: (onStep: OnStep) => Promise<void>;
};

export const worktreesFixture = async (given: WorktreesFixture = {}) => {
  const { docker = true, proxy = 'running', failStart, offered = ['api', 'app'] } = given;
  const { vms = {}, prepareVm = async () => {} } = given;
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktrees-')));

  process.env['XDG_CONFIG_HOME'] = join(directory, 'config');

  const { repo, root } = await buildRepository(directory);

  for (const [name, kind] of Object.entries(vms)) {
    await runsInVm(join(root, name), root, kind);

    if (kind !== 'copy') await lock(join(root, name), 'uchg');
  }

  const devvm = join(directory, 'devvm');

  const listed = Object.keys(vms)
    .filter((name) => vms[name] === 'copy')
    .map((name) => ({
      name: `devvm-${name}`,
      folder: join(root, name),
      status: 'Running',
      git: 'clone',
    }));

  await writeFile(devvm, `#!/bin/sh\necho '${JSON.stringify({ vms: listed })}'\n`, { mode: 0o755 });

  const running = new Map([[join(root, 'hosted'), [endpoint('ap-1', 'api', 3001)]]]);
  const calls: [string, unknown][] = [];
  const dockerCalls: string[][] = [];
  let state = proxy;

  const ok = (result: unknown) => ({ ok: true as const, result });

  const prepare = async (input: object, onStep: OnStep = () => {}) => {
    const { root, name, branch } = PrepareSchema.parse(input);
    const workspace = join(root, name);

    try {
      await prepareVm(onStep);
    } catch (error) {
      return { ok: false as const, error: String(error) };
    }

    await runsInVm(workspace, root, 'own');

    return ok({ workspace, branch });
  };

  const run: ManagedRunner = async (command, input, onStep) => {
    const { workspace, services } = InputSchema.parse(input);

    calls.push([command, input]);

    switch (command) {
      case 'services':
        return ok(offered.map((id) => ({ id, kind: 'api', dependencies: [], setupFiles: [] })));
      case 'status':
        return ok({ running: running.has(workspace), services: running.get(workspace) ?? [] });
      case 'prepare':
        return prepare(input, onStep);
      case 'start':
        if (failStart) return { ok: false as const, error: failStart };

        running.set(
          workspace,
          (services ?? []).map((service, index) => endpoint('ap-1', service, 3001 + index)),
        );

        return ok({ services: running.get(workspace), notes: ['Sign in as chell.'] });
      case 'stop':
        running.delete(workspace);

        return ok({ stopped: 1 });
      case 'remove':
        running.delete(workspace);
        await lock(workspace, 'nouchg');

        return ok({ removed: true });
      default:
        return { ok: false as const, error: `The fixture has no ${command}.` };
    }
  };

  const runDocker: DockerRun = async (args) => {
    dockerCalls.push(args);

    if (args[0] === 'start') state = 'running';

    if (args[0] === 'stop') state = 'exited';

    return { stdout: args[0] === 'ps' ? state : 'visor-managed-proxy' };
  };

  const client = managedClient({
    select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
    run,
    docker: {
      ready: async () => docker,
      run: runDocker,
    },
  });

  return {
    repo,
    root,
    devvm,
    managed: {
      ...client,
      shell: async (workspace: string) => {
        calls.push(['shell', workspace]);

        return ['ssh', 'fixture-vm'];
      },
    },
    requests: (command: string) =>
      calls.filter(([name]) => name === command).map(([, input]) => input),
    dockerCalls,
    remove: async () => {
      for (const name of Object.keys(vms)) await lock(join(root, name), 'nouchg').catch(() => {});

      await rm(directory, { recursive: true, force: true });
    },
  };
};

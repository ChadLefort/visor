import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { managedClient } from '@visor/cli-shared/managed/client';
import type { ManagedRunner } from '@visor/cli-shared/managed/client';
import type { ContainerRun } from '@visor/cli-shared/managed/containers/run';
import { saveRouting, writeRoutes } from '@visor/cli-shared/managed/proxy/proxy';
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
  const box = await saveRouting(join(root, 'box'), 'ap-2');
  const side = await saveRouting(join(root, 'side'), 'ap-3');

  await mkdir(join(root, 'hosted', 'node_modules', 'astro'), { recursive: true });
  await mkdir(join(root, 'side', 'node_modules', 'astro'), { recursive: true });
  await writeFile(join(root, 'hosted', '.gitignore'), 'node_modules\n.gitignore\n');
  await writeFile((await workspaceFiles(box.workspace)).container, '{}');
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

const InputSchema = z.object({
  workspace: z.string().default(''),
  services: z.array(z.string()).optional(),
});

type WorktreesFixture = { docker?: boolean; proxy?: string; failStart?: string };

export const worktreesFixture = async (given: WorktreesFixture = {}) => {
  const { docker = true, proxy = 'running', failStart } = given;
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'visor-worktrees-')));

  process.env['XDG_CONFIG_HOME'] = join(directory, 'config');

  const { repo, root } = await buildRepository(directory);

  const running = new Map([[join(root, 'hosted'), [endpoint('ap-1', 'api', 3001)]]]);
  const calls: [string, unknown][] = [];
  const dockerCalls: string[][] = [];
  let state = proxy;

  const ok = (result: unknown) => ({ ok: true, result });

  const run: ManagedRunner = async (command, input) => {
    const { workspace, services } = InputSchema.parse(input);

    calls.push([command, input]);

    switch (command) {
      case 'services':
        return ok(
          ['api', 'app'].map((id) => ({ id, kind: 'api', dependencies: [], setupFiles: [] })),
        );
      case 'status':
        return ok({ running: running.has(workspace), services: running.get(workspace) ?? [] });
      case 'prepare':
        return ok({ workspace: join(root, 'fresh'), branch: 'fresh' });
      case 'start':
        if (failStart) return { ok: false, error: failStart };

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

        return ok({ removed: true });
      default:
        return { ok: false, error: `The fixture has no ${command}.` };
    }
  };

  const containers: ContainerRun = async (_command, args) => {
    dockerCalls.push(args);

    if (args[0] === 'start') state = 'running';

    if (args[0] === 'stop') state = 'exited';

    return { stdout: args[0] === 'ps' ? state : 'visor-managed-proxy', exitCode: 0 };
  };

  return {
    repo,
    root,
    managed: managedClient({
      select: async () => ({ name: 'fixture', services: [], launches: () => [] }),
      run,
      docker: {
        ready: async () => docker,
        workspaces: async () => [...running.keys()],
        run: containers,
      },
    }),
    requests: (command: string) =>
      calls.filter(([name]) => name === command).map(([, input]) => input),
    dockerCalls,
    remove: () => rm(directory, { recursive: true, force: true }),
  };
};

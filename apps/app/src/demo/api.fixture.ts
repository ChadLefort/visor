import { spyOn } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createApiHandler } from '~/server/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import type { Config } from '~/server/runtime/config';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';

/**
 * A demo's folders in a temp folder: its `home` with a repository in it, and `outside` beside it,
 * which stands for the rest of this Mac. The app's folder rules take `root` as the owner's home, so
 * only what a demo adds keeps `outside` out of reach.
 */
export type DemoPaths = {
  root: string;
  home: string;
  repository: string;
  outside: string;
  database: string;
};

const commandOf = (input: unknown): string[] => {
  if (Array.isArray(input)) return input.map(String);

  return typeof input === 'object' && input !== null && 'cmd' in input && Array.isArray(input.cmd)
    ? input.cmd.map(String)
    : [];
};

/**
 * Refuses every program but git, and gives the ones asked for, so a test of what a demo starts can
 * fail without anything having run on this Mac.
 */
export const refuseSpawns = () => {
  const spawn = Bun.spawn.bind(Bun);
  const asked: string[][] = [];

  const spy = spyOn(Bun, 'spawn').mockImplementation(((...args: Parameters<typeof Bun.spawn>) => {
    const command = commandOf(args[0]);

    if (basename(command[0] ?? '') === 'git') return spawn(...args);

    asked.push(command);
    throw new Error(`A demo test started ${command.join(' ')}.`);
  }) as typeof Bun.spawn);

  return { asked, restore: () => spy.mockRestore() };
};

/** A fixture app opened with what `options` adds, behind the real API and signed in as its owner. */
export const openDemoApi = async (
  options: (
    paths: DemoPaths,
    config: Config,
  ) => Partial<ApplicationOptions> | Promise<Partial<ApplicationOptions>> = () => ({}),
) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-demo-api-')));

  const paths: DemoPaths = {
    root,
    home: join(root, 'home'),
    repository: join(root, 'home', 'development', 'chambers'),
    outside: join(root, 'outside'),
    database: join(root, 'profile', 'state.sqlite'),
  };

  for (const repository of [paths.repository, paths.outside]) {
    await mkdir(repository, { recursive: true });
    Bun.spawnSync(['git', 'init', '-q'], { cwd: repository });
  }

  const config = loadConfig({ VISOR_DATABASE: paths.database, JIRA_WORKSPACE: paths.repository });

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
    home: root,
    ...(await options(paths, config)),
  });

  const owner = await createAuthFixture(config.origin);
  const api = createApiHandler(app, config, owner.auth);
  let cookie = '';

  const request = (path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') =>
    api.fetch(
      new Request(new URL(path, config.origin), {
        method,
        headers: { Host: new URL(config.origin).host, Origin: config.origin, Cookie: cookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  const signed = await request('/api/auth/sign-in', owner.credentials);

  cookie = signed.headers.get('set-cookie')?.split(';')[0] ?? '';

  const close = async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  };

  return { ...paths, app, request, close };
};

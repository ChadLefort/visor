import { spyOn } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { createApiHandler } from '~/server/api/api';
import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import type { Config } from '~/server/runtime/config';
import { loadConfig } from '~/server/runtime/config.fixture';
import type { ApplicationOptions } from '~/server/runtime/options';

export type DemoPaths = {
  root: string;
  home: string;
  repository: string;
  outside: string;
  database: string;
};

const SpawnOptionsSchema = z.object({ cmd: z.array(z.unknown()) });

const commandOf = (input: unknown): string[] => {
  if (Array.isArray(input)) return input.map(String);

  return SpawnOptionsSchema.safeParse(input).data?.cmd.map(String) ?? [];
};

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

  const receive = (sent: Request) => {
    sent.headers.set('Host', new URL(config.origin).host);

    return api.fetch(sent);
  };

  const signed = await request('/api/auth/sign-in', owner.credentials);

  cookie = signed.headers.get('set-cookie')?.split(';')[0] ?? '';

  const close = async () => {
    await api.close();
    await app.close();
    await owner.close();
    await rm(root, { recursive: true, force: true });
  };

  return { ...paths, app, request, receive, close };
};

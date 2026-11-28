import { afterAll } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { PROFILE_DATABASE } from '@visor/shared/desktop-runtime';
import { isLoopbackHost } from '@visor/shared/network';
import { requireTestHome } from '@visor/testing/isolation';

import { defaultSettings } from '~/server/settings/settings';

import { type Config, resolveDatabase } from './config';

let root: string | undefined;

// What a test doesn't name comes from a folder made here, once for its process, and never from the
// owner's home: the profile the app keeps chats, usage and voices in, and the skills and agents
// folders it lists and reads.
const fixtureRoot = () => {
  if (!root) {
    const made = mkdtempSync(join(tmpdir(), 'visor-test-config-'));

    root = made;
  }

  return root;
};

// A test file run on its own never reaches an exit listener, so the folder goes with its tests.
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true });

  root = undefined;
});

/** The settings a test can give as environment variables, over the defaults. */
export const loadConfig = (env: NodeJS.ProcessEnv = {}): Config => {
  // The other defaults, and much of what an app does once open, still start from the home.
  requireTestHome();

  const defaults = defaultSettings();
  const host = env.HOST ?? defaults.host;

  if (!isLoopbackHost(host) && !env.PUBLIC_ORIGIN) {
    throw new Error('LAN access requires an explicit PUBLIC_ORIGIN.');
  }

  return {
    ...defaults,
    skillsRoot: join(fixtureRoot(), 'skills'),
    agentsRoot: join(fixtureRoot(), 'agents'),
    host,
    origin: env.PUBLIC_ORIGIN ?? `http://127.0.0.1:${defaults.port}`,
    // The project the fixture board's tickets, PROJ-1 and on, start in.
    ...(env.JIRA_WORKSPACE ? { jiraProjects: { PROJ: [resolve(env.JIRA_WORKSPACE)] } } : {}),
    ...(env.AGENTS_ROOT ? { agentsRoot: resolve(env.AGENTS_ROOT) } : {}),
    ...(env.VISOR_PROVIDER ? { provider: env.VISOR_PROVIDER } : {}),
    ...(env.VISOR_MODEL ? { model: env.VISOR_MODEL } : {}),
    ...(env.VISOR_FAST_MODE === 'true' ? { fastMode: true } : {}),
    database: resolveDatabase(
      env.VISOR_DATABASE ?? join(fixtureRoot(), 'profile', PROFILE_DATABASE),
    ),
  };
};

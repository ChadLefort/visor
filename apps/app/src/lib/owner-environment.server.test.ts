import { expect, it } from 'bun:test';

import { forgetOwnerEnvironment } from './owner-environment.server';

it("unsets the owner's own visor, keys and credentials, and keeps the rest", () => {
  const env: NodeJS.ProcessEnv = {
    PATH: '/usr/bin:/bin',
    TZ: 'UTC',
    VISOR_CLI_PATH: '/owner/bin/visor',
    VISOR_CLI_ENTRY: '/owner/src/index.ts',
    VISOR_CLI_OUT: '/owner/bin/visor',
    DOTENV_PRIVATE_KEY_QA: 'fixture-key',
    GH_TOKEN: 'fixture-token',
    JIRA_API_TOKEN: 'fixture-token',
    GIT_DIR: '/owner/repository/.git',
    CODEX_HOME: '/owner/.codex',
  };

  forgetOwnerEnvironment(env);

  expect(env).toEqual({ PATH: '/usr/bin:/bin', TZ: 'UTC' });
});

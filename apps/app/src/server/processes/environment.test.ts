import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { keepEnvironment } from '@visor/testing/environment/environment.fixture';

import { chatShell, safeEnvironment } from './environment';

const directories: string[] = [];
const BACKEND_ONLY = ['VISOR_CLI_PATH', 'VISOR_CLI_ENTRY', 'VISOR_CLI_OUT'] as const;

keepEnvironment(...BACKEND_ONLY);

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

test("a chat's shell never inherits which visor the backend runs or builds", async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'visor-chat-shell-'));
  let output = '';

  directories.push(cwd);

  for (const name of BACKEND_ONLY) process.env[name] = `/owner/${name}`;

  const result = await chatShell(cwd).exec(
    'printf "%s|%s|%s|%s" "${VISOR_CLI_PATH-unset}" "${VISOR_CLI_ENTRY-unset}" "${VISOR_CLI_OUT-unset}" "${PATH:+path}"',
    {
      cwd,
      onOutput: (text) => {
        output += text;
      },
    },
    BACKGROUND_CONTEXT,
  );

  expect(result.ok).toBe(true);
  expect(output).toBe('unset|unset|unset|path');
});

test('project tools get their toolchain, not which visor the backend runs', () => {
  expect(
    safeEnvironment({ PATH: '/usr/bin', HOME: '/owner', VISOR_CLI_PATH: '/owner/bin/visor' }),
  ).not.toHaveProperty('VISOR_CLI_PATH');
});

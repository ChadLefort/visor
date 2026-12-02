import { afterEach, expect, it } from 'bun:test';

import { agentEnvironment, loadAntigravityBackend } from './provider';

const SECRETS = ['ANTHROPIC_API_KEY', 'GH_TOKEN', 'JIRA_API_TOKEN', 'VISOR_MCP_TOKEN'];

afterEach(() => {
  for (const name of SECRETS) delete process.env[name];
});

it("gives an Antigravity server its toolchain and Google's settings, and none of the backend's credentials", () => {
  for (const name of SECRETS) process.env[name] = 'secret';

  const env = agentEnvironment();

  for (const name of SECRETS) expect([name, env[name]]).toEqual([name, undefined]);

  expect(env.PATH).toBe(process.env.PATH);
  expect(env.NODE).toBe(process.execPath);
  expect(env.PYTHONWARNINGS).toBe('ignore::SyntaxWarning');
});

it("keeps what the package's sign-in set for its own server, like its capture helper", () => {
  for (const name of SECRETS) process.env[name] = 'secret';

  const env = agentEnvironment({
    ...process.env,
    BROWSER: '/tmp/capture/capture-browser',
    PI_ANTIGRAVITY_OAUTH_CAPTURE: '/tmp/capture/authorization-url',
    PATH: `/tmp/capture:${process.env.PATH}`,
  });

  expect(env).toMatchObject({
    BROWSER: '/tmp/capture/capture-browser',
    PI_ANTIGRAVITY_OAUTH_CAPTURE: '/tmp/capture/authorization-url',
    PATH: `/tmp/capture:${process.env.PATH}`,
  });

  for (const name of SECRETS) expect([name, env[name]]).toEqual([name, undefined]);
});

it("says a server that never answered didn't start, rather than repeating its stderr", async () => {
  const { connect } = await loadAntigravityBackend();

  const connection = connect({
    cwd: import.meta.dir,
    command: process.execPath,
    args: ['-e', 'console.error("SyntaxWarning: noise"); setTimeout(() => {}, 10_000)'],
    initializeTimeoutMs: 200,
  });

  const failed = connection.initialize().catch((error: unknown) => error);

  expect(String(await failed)).toContain("Antigravity's server didn't start");
  expect(String(await failed)).not.toContain('SyntaxWarning');
});

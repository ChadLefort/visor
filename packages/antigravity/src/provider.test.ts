import { afterEach, expect, it } from 'bun:test';

import { agentEnvironment } from './provider';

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
});

it("keeps what the package's sign-in set for its own server, like its capture helper", () => {
  for (const name of SECRETS) process.env[name] = 'secret';

  // As the package's manual sign-in builds it: the backend's environment with its helper in front.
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

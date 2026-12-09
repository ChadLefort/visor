import { afterAll, expect, it } from 'bun:test';

import { configure, getLogger } from '@logtape/logtape';

import { loggingConfig } from './logging';

const lines: string[] = [];
const write = (...args: unknown[]) => lines.push(args.map(String).join(' '));
const output = { debug: write, info: write, warn: write, error: write } as unknown as Console;

const testLevel = process.env.VISOR_LOG_LEVEL;

const capture = (level: string) => {
  process.env.VISOR_LOG_LEVEL = level;

  return configure({ ...loggingConfig(output), reset: true });
};

afterAll(() => {
  process.env.VISOR_LOG_LEVEL = testLevel;

  return configure({ ...loggingConfig(), reset: true });
});

it('never prints tokens, credentials or file contents', async () => {
  lines.length = 0;
  await capture('debug');

  const logger = getLogger(['visor', 'test']);
  const github = `ghp_${'a1B2'.repeat(9)}`;
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJvd25lciJ9.c2lnbmF0dXJlLXZhbHVl';

  logger.info('Signed in with {token} as {user}', { token: 'plain-token-value', user: 'owner' });
  logger.warning('Request {request}', {
    request: { method: 'GET', headers: { authorization: 'Bearer header-secret-123' } },
  });
  logger.error('Upstream said: Authorization: Bearer inline-secret-456 and {detail}', {
    detail: `token=${github}&page=2`,
  });
  logger.debug('LSP message {kind}', { kind: 'didOpen', contents: 'const fileSecret = 1;' });
  logger.info(`Session cookie=cookie-secret-789 ${jwt} password: hunter22 api_key=key-secret-0`);
  logger.info('Credentials {password} {apiKey} {cookie}', {
    password: 'pw-secret',
    apiKey: 'api-secret',
    cookie: 'sid=cookie-secret',
  });

  const printed = lines.join('\n');

  expect(lines).toHaveLength(6);
  expect(printed).toContain('page=2');
  expect(printed).toContain('[INF] visor·test: Signed in with [REDACTED] as owner');

  for (const secret of [
    'plain-token-value',
    'header-secret-123',
    'inline-secret-456',
    github,
    jwt,
    'fileSecret',
    'cookie-secret',
    'hunter22',
    'key-secret-0',
    'pw-secret',
    'api-secret',
  ]) {
    expect(printed).not.toContain(secret);
  }
});

it('shows only the set level and above, in any case', async () => {
  lines.length = 0;
  await capture('error');

  const logger = getLogger(['visor', 'test']);

  logger.info('hidden');
  logger.warning('hidden');
  logger.error('shown');

  expect(lines).toEqual([expect.stringContaining('shown')]);

  lines.length = 0;
  await capture('WARNING');
  logger.info('hidden');
  logger.warning('shown');

  expect(lines).toEqual([expect.stringContaining('shown')]);
});

it('logs info and above by default, and ignores a level it does not know', async () => {
  lines.length = 0;
  await capture('loud');

  const logger = getLogger(['visor', 'test']);

  logger.debug('hidden');
  logger.info('shown');

  expect(lines).toEqual([expect.stringContaining('shown')]);
});

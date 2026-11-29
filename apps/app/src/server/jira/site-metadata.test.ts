import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createJiraSiteReader, parseJiraLogin, parseJiraServer } from './site-metadata';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

it('selects only one top-level server scalar and returns only its HTTPS origin', () => {
  expect(
    parseJiraServer(
      'server: https://jira.example.test\nlogin: private-user\ntoken: fixture-do-not-copy',
    ),
  ).toBe('https://jira.example.test');
  expect(parseJiraServer('server: "https://jira.example.test/" # configured site')).toBe(
    'https://jira.example.test',
  );
  expect(parseJiraServer('other:\n  server: https://jira.example.test')).toBeUndefined();

  for (const raw of [
    'server: http://jira.example.test',
    'server: https://user:secret@jira.example.test',
    'server: https://jira.example.test?secret=foo',
    'server: https://jira.example.test#foo',
    'server: https://jira.example.test/browse/PROJ-1',
    'server: https://jira.example.test\nserver: https://other.example.test',
    'server: *secret\nsecret: &secret https://jira.example.test',
    'server: [https://jira.example.test]',
    'server: |\n  https://jira.example.test',
    `server: https://jira.example.test\n${'x'.repeat(65_536)}`,
  ]) {
    expect(parseJiraServer(raw)).toBeUndefined();
  }
});

it('never opens a default or real config and supports an injected reader', async () => {
  const paths: string[] = [];

  const read = async (path: string) => {
    paths.push(path);

    return 'server: https://jira.example.test\nlogin: fixture-only';
  };

  expect(await createJiraSiteReader({ read })()).toBeUndefined();
  expect(paths).toEqual([]);
  expect(await createJiraSiteReader({ configPath: '/fixture/config.yml', read })()).toBe(
    'https://jira.example.test',
  );
  expect(paths).toEqual(['/fixture/config.yml']);
  expect(() => createJiraSiteReader({ configPath: './config.yml' })).toThrow('absolute');
});

it('discovers the documented config-home file and gives an explicit path precedence', async () => {
  const paths: string[] = [];

  const read = async (path: string) => {
    paths.push(path);

    return 'server: https://example.atlassian.net/\nlogin: fixture-only\ntoken: fixture-only';
  };

  expect(await createJiraSiteReader({ configHome: '/fixture/.config', read })()).toBe(
    'https://example.atlassian.net',
  );
  expect(
    await createJiraSiteReader({
      configHome: '/fixture/.config',
      configPath: '/fixture/custom.yml',
      read,
    })(),
  ).toBe('https://example.atlassian.net');
  expect(paths).toEqual(['/fixture/.config/.jira/.config.yml', '/fixture/custom.yml']);
  expect(() => createJiraSiteReader({ configHome: './config' })).toThrow('absolute');

  const missing = createJiraSiteReader({
    configHome: '/fixture/.config',
    configPath: '/fixture/missing.yml',
    read: async (path) => {
      expect(path).toBe('/fixture/missing.yml');
      throw new Error('Missing fixture');
    },
  });

  expect(await missing()).toBeUndefined();
});

it('reads only bounded temporary config files and fails closed on missing metadata', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-jira-site-'));

  directories.push(directory);

  const path = join(directory, 'config.yml');

  await writeFile(path, 'server: https://jira.example.test\nlogin: fixture-only');

  const read = createJiraSiteReader({ configPath: path });

  expect(await read()).toBe('https://jira.example.test');
  await writeFile(path, 'server: https://jira.example.test\n' + 'x'.repeat(65_536));
  expect(await read()).toBeUndefined();
  expect(
    await createJiraSiteReader({ configPath: join(directory, 'missing.yml') })(),
  ).toBeUndefined();
  expect(await createJiraSiteReader({ configPath: directory })()).toBeUndefined();
});

it('propagates cancellation without leaking configuration diagnostics', async () => {
  const controller = new AbortController();

  controller.abort(new Error('Fixture cancelled'));
  let reads = 0;

  const read = createJiraSiteReader({
    configPath: '/fixture/config.yml',
    read: async () => {
      reads++;

      return '';
    },
  });

  await expect(read(controller.signal)).rejects.toThrow('Fixture cancelled');
  expect(reads).toBe(0);

  const failure = createJiraSiteReader({
    configPath: '/fixture/config.yml',
    read: async () => {
      throw new Error('fixture secret diagnostic');
    },
  });

  expect(await failure()).toBeUndefined();
});

it('reads one plain login address from the CLI config', () => {
  expect(parseJiraLogin('server: https://example.atlassian.net\nlogin: chell@example.com\n')).toBe(
    'chell@example.com',
  );
  expect(parseJiraLogin('login: chell@example.com\nlogin: other@example.com')).toBeUndefined();
  expect(parseJiraLogin('login: not an address')).toBeUndefined();
});

import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readCliLogin } from './cli-login';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const readFrom = async (raw: string) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-jira-login-'));

  directories.push(directory);

  const path = join(directory, 'config.yml');

  await writeFile(path, raw);

  return readCliLogin(path);
};

const LOGIN = 'login: chell@example.com';
const FOUND = { url: 'https://jira.example.test', email: 'chell@example.com' };

it("takes the address and email from the CLI's config, and never the token", async () => {
  expect(
    await readFrom(`server: https://jira.example.test\n${LOGIN}\ntoken: fixture-do-not-copy`),
  ).toEqual(FOUND);
  expect(
    await readFrom(`server: "https://jira.example.test/" # configured site\n${LOGIN}`),
  ).toEqual(FOUND);
});

it('takes nothing from a config that is unclear about either', async () => {
  for (const raw of [
    `other:\n  server: https://jira.example.test\n${LOGIN}`,
    `server: http://jira.example.test\n${LOGIN}`,
    `server: https://user:secret@jira.example.test\n${LOGIN}`,
    `server: https://jira.example.test/browse/PROJ-1\n${LOGIN}`,
    `server: https://jira.example.test\nserver: https://other.example.test\n${LOGIN}`,
    `server: *secret\nsecret: &secret https://jira.example.test\n${LOGIN}`,
    `server: https://jira.example.test\n${LOGIN}\n${'x'.repeat(65_536)}`,
    'server: https://jira.example.test\nlogin: not an address',
    `server: https://jira.example.test\n${LOGIN}\nlogin: other@example.com`,
  ]) {
    expect(await readFrom(raw)).toBeUndefined();
  }
});

it('reads nothing from a config that is missing or a folder', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-jira-login-'));

  directories.push(directory);

  expect(await readCliLogin(join(directory, 'missing.yml'))).toBeUndefined();
  expect(await readCliLogin(directory)).toBeUndefined();
});

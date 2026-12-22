import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DevvmRun } from '@visor/cli-shared/vms/devvm';

import { withRegistryLogins } from './registry-logins';

const GITHUB = 'npm.pkg.github.com';

let folder = '';

beforeEach(async () => {
  folder = await realpath(await mkdtemp(join(tmpdir(), 'vm-logins-')));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const base64 = (text: string) => Buffer.from(text).toString('base64');

const placeholder = (name: string) => `devvm-proxy-managed-secret-${name}-0a1b`;

type Secret = { host: string; variable: string; value: string; methods: string; bound: boolean };

const fakeDevvm = (owned: string[] = []) => {
  const secrets = new Map<string, Secret>();
  const reachedVm: string[] = [];
  const answered = (stdout = '') => ({ stdout, output: stdout, exitCode: 0 });

  const flag = (args: string[], name: string) => args[args.indexOf(name) + 1] ?? '';

  const run: DevvmRun = async (command, args, { input = '' } = {}) => {
    if (command === 'ssh') {
      const remote = args.at(-1) ?? '';

      reachedVm.push(remote, input);

      const named = [...secrets].filter(
        ([, { bound, variable }]) => bound && remote.includes(variable),
      );

      return answered(`Welcome\n${named.map(([name]) => `${placeholder(name)}\n`).join('')}`);
    }

    const [group, action = '', name = ''] = args;

    if (group === 'ls') {
      return answered(
        JSON.stringify({ vms: [{ name: 'devvm-shop-1a', folder, status: 'Running' }] }),
      );
    }

    if (group !== 'secret') return answered();

    if (action === '--json') {
      return answered(
        JSON.stringify({
          secrets: [...owned, ...secrets.keys()].map((each) => ({ name: each, used_by: [] })),
        }),
      );
    }

    if (action === 'rm') secrets.delete(name);

    if (action === 'set') {
      secrets.set(name, {
        host: flag(args, '--host'),
        variable: flag(args, '--env'),
        methods: flag(args, '--method'),
        value: input.trim(),
        bound: false,
      });
    }

    const secret = secrets.get(name);

    if (action === 'use' && secret) secret.bound = true;

    if (owned.includes(name)) throw new Error(`Touched ${name}, which is the owner's.`);

    return answered();
  };

  const real = (text: string) =>
    [...secrets].reduce(
      (filled, [name, { value }]) => filled.replaceAll(placeholder(name), value),
      text,
    );

  return { run, secrets, reachedVm, real };
};

const place = () => ({ folder, workspace: folder, tokenHost: GITHUB });

it('gives an install a placeholder for each login, which devvm fills in for its registry alone', async () => {
  const { run, secrets, reachedVm, real } = fakeDevvm();

  const credentials = [
    'ghp_token',
    '//npm.example.com/:_authToken="npm_one"',
    `//old.example.com/npm/:_auth=${base64('ada:hunter2')}`,
    '//pair.example.com/:username=ada',
    `//pair.example.com/:_password=${base64('hunter3')}`,
    `//${GITHUB}/:_authToken=ghp_token`,
    '',
  ].join('\n');

  const given = await withRegistryLogins(
    place(),
    credentials,
    async (input) => {
      const [token = '', bearer = '', basic = '', user, password = '', github = ''] =
        input.split('\n');

      const valueOf = (line: string) => line.slice(line.indexOf('=') + 1);
      const plain = (line: string) => real(Buffer.from(valueOf(line), 'base64').toString());

      expect(real(token)).toBe('ghp_token');
      expect(real(bearer)).toBe('//npm.example.com/:_authToken=npm_one');
      expect(plain(basic)).toBe('ada:hunter2');
      expect(user).toBe('//pair.example.com/:username=ada');
      expect(plain(password)).toBe('hunter3');
      expect(real(github)).toBe(`//${GITHUB}/:_authToken=ghp_token`);

      expect(
        [...secrets.values()].map(({ host, value, methods }) => ({ host, value, methods })),
      ).toEqual([
        { host: GITHUB, value: 'ghp_token', methods: 'GET,HEAD' },
        { host: 'npm.example.com', value: 'npm_one', methods: 'GET,HEAD' },
        { host: 'old.example.com', value: 'hunter2', methods: 'GET,HEAD' },
        { host: 'pair.example.com', value: 'hunter3', methods: 'GET,HEAD' },
      ]);

      return input;
    },
    run,
  );

  for (const login of ['ghp_token', 'npm_one', 'hunter2', 'hunter3']) {
    for (const text of [given, ...reachedVm]) {
      expect(text).not.toContain(login);
      expect(text).not.toContain(base64(login));
    }
  }

  expect(secrets.size).toBe(0);
});

it('keeps a login devvm can’t send for the VM out of it', async () => {
  const { run } = fakeDevvm();

  const given = await withRegistryLogins(
    place(),
    '\n//localhost:4873/:_authToken=npm_local\n//npm.example.com/:_authToken=${NODE_AUTH_TOKEN}\n',
    async (input) => input,
    run,
  );

  expect(given).toBe('\n//npm.example.com/:_authToken=${NODE_AUTH_TOKEN}\n');
});

it('takes the logins away when the install fails, and never touches the owner’s secrets', async () => {
  const { run, secrets } = fakeDevvm(['stripe', 'visor-login-of-another-install']);

  await expect(
    withRegistryLogins(
      place(),
      '\n//npm.example.com/:_authToken=npm_one\n',
      async () => {
        expect(secrets.size).toBe(1);

        throw new Error('npm ci failed');
      },
      run,
    ),
  ).rejects.toThrow('npm ci failed');

  expect(secrets.size).toBe(0);
});

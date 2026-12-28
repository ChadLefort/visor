import { afterEach, beforeEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { DevvmRun } from '@visor/cli-shared/vms/devvm';
import { runInShell } from '@visor/cli-shared/vms/vm-shell.fixture';

import { giveRegistryLogins, registryLoginsOf } from './registry-logins';

const GITHUB = 'npm.pkg.github.com';

let root = '';

beforeEach(async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vm-logins-')));

  for (const name of ['repo', 'home', 'guest']) await mkdir(join(root, name));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

const base64 = (text: string) => Buffer.from(text).toString('base64');

const placeholder = (name: string) => `devvm-proxy-managed-secret-${name}-0a1b`;

type Secret = { host: string; variable: string; value: string; methods: string; bound: boolean };

const fakeDevvm = () => {
  const secrets = new Map<string, Secret>();
  const reachedVm: string[] = [];
  const answered = (stdout = '') => ({ stdout, output: stdout, exitCode: 0 });
  const flag = (args: string[], name: string) => args[args.indexOf(name) + 1] ?? '';

  const inVm = (remote: string, input: string) => {
    const bound = [...secrets].filter(([, secret]) => secret.bound);

    reachedVm.push(remote, input);

    return runInShell(remote, input, {
      HOME: join(root, 'guest'),
      ...Object.fromEntries(bound.map(([name, { variable }]) => [variable, placeholder(name)])),
    });
  };

  const run: DevvmRun = async (command, args, { input = '' } = {}) => {
    if (command === 'ssh') return inVm(args.at(-1) ?? '', input);

    const [group, action = '', name = ''] = args;

    if (group === 'ls') {
      const vm = { name: 'devvm-shop-1a', folder: join(root, 'repo'), status: 'Running' };

      return answered(JSON.stringify({ vms: [vm] }));
    }

    if (group !== 'secret') return answered();

    if (action === '--json') {
      const listed = [...secrets].map(([id, { variable, bound }]) => ({
        name: id,
        used_by: bound ? ['devvm-shop-1a'] : [],
        env: variable,
      }));

      return answered(JSON.stringify({ secrets: listed }));
    }

    if (action === 'set' && flag(args, '--host').startsWith('localhost')) {
      return { stdout: '', output: 'devvm: localhost is only ever internal.', exitCode: 1 };
    }

    if (action === 'set') {
      const variable = flag(args, '--env');
      const other = [...secrets].find(([id, held]) => id !== name && held.variable === variable);

      if (other) {
        const said = `devvm: Your ${other[0]} secret already gives VMs its placeholder in ${variable}.`;

        return { stdout: '', output: said, exitCode: 1 };
      }

      secrets.set(name, {
        host: flag(args, '--host'),
        variable,
        methods: flag(args, '--method'),
        value: input.trim(),
        bound: secrets.get(name)?.bound ?? false,
      });
    }

    const secret = secrets.get(name);

    if (action === 'use' && secret) secret.bound = true;

    return answered();
  };

  const real = (text: string) =>
    [...secrets].reduce(
      (filled, [name, { value }]) => filled.replaceAll(placeholder(name), value),
      text,
    );

  return { run, secrets, reachedVm, real };
};

const ownerHas = (...lines: string[]) =>
  writeFile(join(root, 'home', '.npmrc'), `${lines.join('\n')}\n`);

const repoNames = (...hosts: string[]) =>
  writeFile(
    join(root, 'repo', '.npmrc'),
    hosts.map((host, index) => `@scope${index}:registry=https://${host}/\n`).join(''),
  );

const loginsOf = (token = '') =>
  registryLoginsOf(join(root, 'repo'), {
    home: join(root, 'home'),
    readToken: async () => token,
  });

const guestLines = async () =>
  (await readFile(join(root, 'guest', '.npmrc'), 'utf8')).trim().split('\n');

it('leaves a VM a placeholder for each login, which devvm fills in for its registry alone', async () => {
  const { run, secrets, reachedVm, real } = fakeDevvm();

  await repoNames('npm.example.com', 'old.example.com', 'pair.example.com', GITHUB);
  await ownerHas(
    '//npm.example.com/:_authToken="npm_one"',
    `//old.example.com/npm/:_auth=${base64('ada:hunter2')}`,
    '//pair.example.com/:username=ada',
    `//pair.example.com/:_password=${base64('hunter3')}`,
    '//unnamed.example.com/:_authToken=npm_unnamed',
  );

  await giveRegistryLogins(join(root, 'repo'), await loginsOf('ghp_token'), {}, run);

  const lines = await guestLines();
  const [bearer = '', basic = '', user, password = '', github = ''] = lines;
  const valueOf = (line: string) => line.slice(line.indexOf('=') + 1);
  const plain = (line: string) => real(Buffer.from(valueOf(line), 'base64').toString());

  expect(real(bearer)).toBe('//npm.example.com/:_authToken=npm_one');
  expect(plain(basic)).toBe('ada:hunter2');
  expect(user).toBe('//pair.example.com/:username=ada');
  expect(plain(password)).toBe('hunter3');
  expect(real(github)).toBe(`//${GITHUB}/:_authToken=ghp_token`);
  expect(lines).toHaveLength(5);

  expect(
    [...secrets.values()].map(({ host, value, methods }) => ({ host, value, methods })),
  ).toEqual([
    { host: GITHUB, value: 'ghp_token', methods: 'GET,HEAD' },
    { host: 'npm.example.com', value: 'npm_one', methods: 'GET,HEAD' },
    { host: 'old.example.com', value: 'hunter2', methods: 'GET,HEAD' },
    { host: 'pair.example.com', value: 'hunter3', methods: 'GET,HEAD' },
    { host: GITHUB, value: 'ghp_token', methods: 'GET,HEAD' },
  ]);
  expect([...secrets.values()][0]?.variable).toBe('NODE_AUTH_TOKEN');

  for (const login of ['ghp_token', 'npm_one', 'hunter2', 'hunter3', 'npm_unnamed']) {
    for (const text of [...lines, ...reachedVm]) {
      expect(text).not.toContain(login);
      expect(text).not.toContain(base64(login));
    }
  }
});

it('gives a changed login again in place of the old one, and keeps the rest of the VM’s npm settings', async () => {
  const { run, secrets, real } = fakeDevvm();

  await writeFile(join(root, 'guest', '.npmrc'), 'fund=false\n//other.example.com/:_authToken=x\n');
  await repoNames('npm.example.com');

  for (const token of ['npm_old', 'npm_new']) {
    await ownerHas(`//npm.example.com/:_authToken=${token}`);
    await giveRegistryLogins(join(root, 'repo'), await loginsOf(), {}, run);
  }

  expect((await guestLines()).map(real)).toEqual([
    '//npm.example.com/:_authToken=npm_new',
    'fund=false',
    '//other.example.com/:_authToken=x',
  ]);
  expect([...secrets.values()].map(({ value }) => value)).toEqual(['npm_new']);
});

it('leaves a secret of the owner’s own in the variable it already fills', async () => {
  const { run, secrets, real } = fakeDevvm();
  const theirs = { host: GITHUB, variable: 'NODE_AUTH_TOKEN', value: 'ghp_theirs', methods: '*' };

  secrets.set('my-packages', { ...theirs, bound: false });
  await repoNames(GITHUB);
  await giveRegistryLogins(join(root, 'repo'), await loginsOf('ghp_token'), {}, run);

  expect((await guestLines()).map(real)).toEqual([`//${GITHUB}/:_authToken=ghp_token`]);
  expect([...secrets.values()].map(({ value, bound }) => [value, bound])).toEqual([
    ['ghp_theirs', false],
    ['ghp_token', true],
  ]);
});

it('leaves out a login that devvm refuses, says so, and gives the others', async () => {
  const { run, secrets, real } = fakeDevvm();

  await repoNames('localhost:4873', 'npm.example.com');
  await ownerHas('//localhost:4873/:_authToken=npm_local', '//npm.example.com/:_authToken=npm_one');

  expect(await giveRegistryLogins(join(root, 'repo'), await loginsOf(), {}, run)).toEqual([
    'The VM has no login for localhost:4873. devvm failed: localhost is only ever internal.',
  ]);
  expect((await guestLines()).map(real)).toEqual(['//npm.example.com/:_authToken=npm_one']);
  expect([...secrets.values()].map(({ value }) => value)).toEqual(['npm_one']);
});

it('says when devvm refuses the token it gives beside a login', async () => {
  const { run } = fakeDevvm();

  const refusing: DevvmRun = async (command, args, options) =>
    args.includes('set') && args.includes('NODE_AUTH_TOKEN')
      ? { stdout: '', output: 'devvm: That name is taken.', exitCode: 1 }
      : run(command, args, options);

  await repoNames(GITHUB);

  expect(
    await giveRegistryLogins(join(root, 'repo'), await loginsOf('ghp_token'), {}, refusing),
  ).toEqual([`The VM has no NODE_AUTH_TOKEN for ${GITHUB}. devvm failed: That name is taken.`]);
});

it('a repository that names no private registry gets no login, and gh is never asked for its token', async () => {
  const asked = async () => {
    const readToken = async () => {
      throw new Error('Asked gh for its token.');
    };

    return registryLoginsOf(join(root, 'repo'), { home: join(root, 'home'), readToken });
  };

  await ownerHas(`//${GITHUB}/:_authToken=home-token`);
  expect(await asked()).toEqual({ token: '', lines: [] });

  // oxlint-disable-next-line visor/comments -- Git commits links as they are
  // A committed link to the owner's own ~/.npmrc names nothing: only the repository's own file does.
  await symlink(join(root, 'home', '.npmrc'), join(root, 'repo', '.npmrc'));
  expect(await asked()).toEqual({ token: '', lines: [] });

  await writeFile(
    join(root, 'repo', '.yarnrc.yml'),
    `npmScopes:\n  owner:\n    npmRegistryServer: "https://${GITHUB}"\n`,
  );
  expect((await loginsOf('gh-token')).lines.map(({ secret }) => secret)).toEqual(['home-token']);
});

it('renews the logins a VM has, and gives it no new one because a shared file names its registry', async () => {
  const { run, secrets, real } = fakeDevvm();
  const repo = join(root, 'repo');

  await repoNames('npm.example.com');
  await ownerHas('//npm.example.com/:_authToken=npm_old');
  await giveRegistryLogins(repo, await loginsOf(), {}, run);

  await repoNames('npm.example.com', 'private.example.com', GITHUB);
  await ownerHas(
    '//npm.example.com/:_authToken=npm_new',
    '//private.example.com/:username=ada',
    `//private.example.com/:_password=${base64('hunter2')}`,
  );

  const refused = await giveRegistryLogins(
    repo,
    await loginsOf('ghp_token'),
    { renews: true },
    run,
  );

  expect((await guestLines()).map(real)).toEqual(['//npm.example.com/:_authToken=npm_new']);
  expect([...secrets.values()].map(({ value }) => value)).toEqual(['npm_new']);
  expect(refused.join('\n')).toContain('no login for private.example.com');
  expect(refused.join('\n')).toContain(`visor vm logins '{"folder":"${repo}"}'`);

  await giveRegistryLogins(repo, await loginsOf('ghp_token'), {}, run);
  expect([...secrets.values()].map(({ value }) => value)).toContain('hunter2');
});

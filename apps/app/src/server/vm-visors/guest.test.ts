import { afterEach, beforeEach, expect, it } from 'bun:test';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { RequestError } from '@visor/shared/responses';
import { UNREADABLE_VM } from '@visor/shared/vms/vm-protocol';
import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt, makeRepo, removeRepos } from '~/server/git/repo.fixture';

import { openGuest } from './guest';
import type { OpenOptions } from './guest';
import { passwordOf } from './passwords';
import { cronsVmPath } from './paths';

const FOLDER = '/work/shop';
const { PATH, VISOR_CLI_PATH } = process.env;

let root: string;

const command = async (name: string, script: string) => {
  const path = join(root, name);

  await Bun.write(path, script);
  await chmod(path, 0o755);

  return path;
};

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'visor-guest-'));

  await command(
    'ssh',
    `#!${process.execPath}
const forwarded = process.argv.find((each) => each.startsWith('127.0.0.1:'));
if (forwarded) {
  Bun.serve({ port: Number(forwarded.split(':')[1]), hostname: '127.0.0.1', fetch: () => new Response('', { status: 401 }) });
  await Bun.write('${root}/tunnel', String(process.pid));
}
`,
  );

  await command('devvm', '#!/bin/sh\nexit 1\n');
  process.env.PATH = `${root}:${PATH}`;
});

afterEach(async () => {
  process.env.PATH = PATH;

  if (VISOR_CLI_PATH === undefined) delete process.env.VISOR_CLI_PATH;
  else process.env.VISOR_CLI_PATH = VISOR_CLI_PATH;

  await rm(root, { recursive: true, force: true });
  await removeRepos();
});

const listing = async (vms: object[]) => {
  process.env.VISOR_CLI_PATH = await command(
    'visor',
    `#!/bin/sh\ncat > /dev/null\necho "$*" >> '${root}/asked'\necho '${JSON.stringify({ ok: true, result: vms })}'\n`,
  );
};

const options = (): OpenOptions => ({
  profile: join(root, 'profile'),
  visor: {
    get: async () => ({ path: join(root, 'ssh'), version: '1' }),
    held: async () => ({ path: join(root, 'ssh'), version: '1' }),
    found: async () => {},
  },
  onStep: () => {},
  makes: true,
  starts: true,
  ports: async () => ({ min: 3960, max: 3999 }),
  capabilities: async () => ({ status: 'missing' }),
  owner: { atConnect: async () => {}, skills: async () => ({ version: '1', files: [] }) },
  busy: async () => false,
  signal: new AbortController().signal,
});

const shopVm = {
  name: 'devvm-shop',
  folder: FOLDER,
  running: true,
  clone: false,
  network: 'internet',
  image: 'base',
  desktop: false,
};

const canCopy = {
  status: 'ready' as const,
  cli: { id: 'default', version: '1.0.0' },
  capabilities: ['vm-copies' as const],
  others: [],
};

const alive = (pid: number) => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

it('closes the tunnel to a VM that it can’t sign in to', async () => {
  await listing([shopVm]);

  await expect(openGuest(FOLDER, options())).rejects.toThrow("this computer didn't set up");

  const pid = Number(await Bun.file(join(root, 'tunnel')).text());

  expect(pid).toBeGreaterThan(0);
  await eventually(() => !alive(pid));
});

const connected = async ({
  busy = async () => false,
  start = JSON.stringify({ ok: true, result: shopVm }),
}: {
  busy?: OpenOptions['busy'];
  start?: string;
}) => {
  await command(
    'ssh',
    `#!${process.execPath}
const forwarded = process.argv.find((each) => each.startsWith('127.0.0.1:'));
if (forwarded) {
  Bun.serve({ port: Number(forwarded.split(':')[1]), hostname: '127.0.0.1', fetch: () => new Response('', { headers: { 'Set-Cookie': 'session=1' } }) });
}
`,
  );
  process.env.VISOR_CLI_PATH = await command(
    'visor',
    `#!/bin/sh
cat > /dev/null
echo "$2" >> '${root}/asked'
case "$2" in
  list) echo '${JSON.stringify({ ok: true, result: [shopVm] })}' ;;
  start) echo '${start}' ;;
  logins) echo '{"ok":true,"result":{"given":true}}' ;;
  ports) echo '{"ok":true,"result":{"opened":true}}' ;;
  *) echo '{"ok":true,"result":{}}' ;;
esac
`,
  );

  const guest = await openGuest(FOLDER, { ...options(), starts: false, busy });

  guest.close();
};

const asked = () => Bun.file(join(root, 'asked')).text();

it('launches a running VM and gives it your registry logins again when it connects', async () => {
  await connected({});
  expect(await asked()).toContain('start\nlogins');
});

it('still connects when devvm won’t launch a VM', async () => {
  await connected({ start: '{"ok":false,"error":"devvm failed: its CA folder is a link."}' });
  expect(await asked()).toContain('start');
});

it('leaves a VM alone where something works', async () => {
  await connected({ busy: async () => true });
  expect(await asked()).not.toMatch(/start|logins/);
});

it('says that devvm can’t read a chat’s VM, not that it was deleted, and makes no other', async () => {
  const refusal = { ok: false, error: `${UNREADABLE_VM} devvm-shop. Fix the file.` };

  await Bun.write(join(root, 'refusal'), JSON.stringify(refusal));
  process.env.VISOR_CLI_PATH = await command(
    'visor',
    `#!/bin/sh
grep -qF '"folders":["${FOLDER}"]' && cat '${root}/refusal' || echo '{"ok":true,"result":[]}'
`,
  );

  for (const makes of [true, false]) {
    await expect(openGuest(FOLDER, { ...options(), makes })).rejects.toThrow('Fix the file');
  }
});

const startsForReal = () =>
  command(
    'ssh',
    `#!/bin/bash
case "$*" in *guest-serve.ts*) eval "set -- \${@: -1}"; HOME='${root}/home' exec bash -c "\${@: -1}" ;; esac
`,
  );

it('connects to a Visor that answers in a VM whose copy has no working Git', async () => {
  const { path: folder } = await makeRepo();
  const vm = { ...shopVm, folder, clone: true };

  await passwordOf(vm, options().profile);
  await listing([vm]);
  await command('curl', '#!/bin/sh\nexit 0\n');
  await startsForReal();

  for (const damaged of ['.git/HEAD', '.git']) {
    await rm(join(folder, damaged), { recursive: true });
    await expect(openGuest(folder, options())).rejects.toThrow("isn't answering");
  }
});

it('keeps the worktrees and pnpm’s store inside a VM’s copy out of its Git status', async () => {
  const { path: folder } = await makeRepo();
  const exclude = join(folder, '.git/info/exclude');
  const vm = { ...shopVm, folder, clone: true };

  await Bun.write(exclude, 'notes.md');
  await passwordOf(vm, options().profile);
  await listing([vm]);
  await command('curl', '#!/bin/sh\nexit 1\n');
  await startsForReal();

  for (let connects = 0; connects < 2; connects++) {
    await expect(openGuest(folder, options())).rejects.toThrow('Starting Visor in the VM failed');
  }

  gitAt(folder, 'worktree', 'add', '-q', '-b', 'fix', join(folder, '.worktrees/fix'));
  await Bun.write(join(folder, '.pnpm-store/v11/files/00/1a'), '');
  await Bun.write(join(folder, '.worktrees/fix/.pnpm-store/v11/files/00/1a'), '');

  expect(gitAt(folder, 'status', '--porcelain')).toBe('');
  expect(gitAt(join(folder, '.worktrees/fix'), 'status', '--porcelain')).toBe('');
  expect((await Bun.file(exclude).text()).split('\n').filter(Boolean)).toEqual([
    'notes.md',
    '.worktrees/',
    '.pnpm-store/',
  ]);
});

it('makes no VM when there is no copy of Visor to put in it', async () => {
  await listing([]);

  const { visor, ...rest } = options();

  const found = async () => {
    throw new Error('this build has none');
  };

  await expect(openGuest(FOLDER, { ...rest, visor: { ...visor, found } })).rejects.toThrow(
    'this build has none',
  );
  expect(await Bun.file(join(root, 'asked')).text()).toBe('vm list\n');
});

it('makes no VM with a visor that can’t give one its own copy', async () => {
  await listing([]);

  await expect(openGuest(FOLDER, options())).rejects.toThrow('Update your Visor CLI');
  expect(await Bun.file(join(root, 'asked')).text()).toBe('vm list\n');
});

it('names the step a VM’s setup failed at, with the end of what it printed and nothing secret', async () => {
  const { path: project } = await makeRepo();

  process.env.VISOR_CLI_PATH = await command(
    'visor',
    `#!/bin/sh
cat > /dev/null
case "$1 $2" in
  'vm list') echo '{"ok":true,"result":[]}' ;;
  'managed prepare')
    echo '{"step":"packages"}' >&2
    printf '%s' '{"ok":false,"error":"Installing its packages in the VM failed:\\nResolving\\nDB_URL=postgres://owner:hunter22@db\\nnpm_config__authToken=abcdef123456\\nerror: no space left on device"}' ;;
esac
`,
  );

  const refused = await openGuest(project, {
    ...options(),
    capabilities: async () => canCopy,
  }).catch((error: unknown) => error);

  if (!(refused instanceof RequestError)) throw new Error('Expected a refusal.');

  expect(refused.message).toStartWith('Installing the project’s packages in the VM failed: ');
  expect(refused.message).toContain('error: no space left on device.');
  expect(refused.message).toEndWith('then try again.');
  expect(refused.message).not.toMatch(/hunter22|abcdef123456|Resolving/);
});

it('says why Visor didn’t start in a VM that is up', async () => {
  await listing([shopVm]);
  await command(
    'ssh',
    `#!/bin/sh
case "$*" in *guest-serve.ts*) echo 'error: Cannot find module' >&2; exit 1 ;; esac
`,
  );

  await expect(openGuest(FOLDER, options())).rejects.toThrow(
    'Starting Visor in the VM failed: error: Cannot find module. Run devvm stop in the VM’s folder, then try again.',
  );
});

it('stops a command whose output in the VM never ends', async () => {
  await listing([shopVm]);
  await command(
    'ssh',
    `#!/bin/sh
case "$*" in *guest-serve.ts*) echo $$ > '${root}/pid'; exec yes ;; esac
`,
  );

  await expect(openGuest(FOLDER, options())).rejects.toThrow('sent more than');

  const pid = Number(await Bun.file(join(root, 'pid')).text());

  await eventually(() => !alive(pid));
});

it('makes the VM that crons without a project share in a folder that is no repository', async () => {
  const cli = await command(
    'visor',
    `#!/bin/sh
case "$2" in
  list) cat > /dev/null; echo '{"ok":true,"result":[]}' ;;
  create) cat > '${root}/created'; echo '{"ok":false,"error":"devvm is out of space."}' ;;
esac
`,
  );

  process.env.VISOR_CLI_PATH = cli;

  const making = { ...options(), capabilities: async () => canCopy };
  const folder = cronsVmPath(making.profile);

  await expect(openGuest(folder, making)).rejects.toThrow(
    'Making the VM failed: devvm is out of space. Check that devvm can make a VM on this computer, then try again.',
  );
  expect(await Bun.file(join(root, 'created')).json()).toEqual({
    folder,
    clone: false,
  });

  await expect(openGuest(root, making)).rejects.toThrow("isn't one");
});

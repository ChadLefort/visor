import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { devvmSshConfig } from '@visor/shared/vms/ssh-config.node';
import { UNREADABLE_VM, VmResults } from '@visor/shared/vms/vm-protocol';
import { LIST_REMOTES, vmRemoteIn } from '@visor/shared/vms/vm-remote';
import { execa } from 'execa';

import {
  allowHost,
  blockedHosts,
  createVm,
  fetchClone,
  findVm,
  forwardPorts,
  giveVmLogins,
  listVms,
  releasePorts,
  removeVm,
  requireVm,
  sendToClone,
  shortId,
  startVm,
  stopVm,
  vmExec,
} from './devvm';
import type { DevvmRun } from './devvm';

const SITE = { host: 'example.com', port: 443 };

const LOGIN = {
  host: SITE.host,
  variable: 'VISOR_DEVVM_CHECK',
  value: `check-${Bun.randomUUIDv7()}`,
};

const AS_VISOR = ['-c', 'user.name=Visor', '-c', 'user.email=visor@example.com'];
const WORKTREE = '.worktrees/ticket';

const folder = await realpath(await mkdtemp(join(tmpdir(), 'visor-devvm-check-')));

const git = async (...args: string[]) =>
  (await execa('git', [...AS_VISOR, ...args], { cwd: folder })).stdout.trim();

const tryInVm = (...argv: string[]) => vmExec(folder, folder, argv, { capture: true });

const inVm = async (...argv: string[]) => {
  const { stdout, output, exitCode } = await tryInVm(...argv);

  assert.equal(exitCode, 0, `${argv.join(' ')} failed in the VM: ${output}`);

  return stdout.trim();
};

const gitInVm = (...args: string[]) => inVm('git', ...AS_VISOR, ...args);

const until = async (what: string, isTrue: () => Promise<boolean>) => {
  const deadline = Date.now() + 20_000;

  while (!(await isTrue())) {
    assert.ok(Date.now() < deadline, `${what} didn't happen within 20 seconds`);
    await Bun.sleep(250);
  }
};

const freePort = () => {
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() });
  const { port } = server;

  void server.stop(true);
  assert.ok(port);

  return String(port);
};

const makeRepository = async () => {
  await mkdir(join(folder, '.devcontainer'));
  await writeFile(
    join(folder, '.devcontainer/devcontainer.json'),
    JSON.stringify({ build: { dockerfile: 'Dockerfile' } }),
  );
  await writeFile(join(folder, '.devcontainer/Dockerfile'), 'FROM scratch\n');
  await writeFile(join(folder, 'cake.txt'), 'one\n');
  await git('init', '--quiet', '--initial-branch=main');
  await git('add', '.');
  await git('commit', '--quiet', '--message=One cake');
};

const sshConfigTime = async () => (await stat(devvmSshConfig())).mtimeMs;

const withDamagedState = async (vm: string, look: (run: DevvmRun) => Promise<void>) => {
  const data = dirname(devvmSshConfig());
  const home = await mkdtemp(join(tmpdir(), 'visor-devvm-damaged-'));
  const id = vm.slice(vm.lastIndexOf('-') + 1);
  const state = join(home, 'devvm/vms', id);

  const run: DevvmRun = async (command, args) => {
    const { stdout, all, exitCode } = await execa(command, args, {
      env: { XDG_DATA_HOME: home },
      stdin: 'ignore',
      all: true,
      reject: false,
    });

    return { stdout, output: all, exitCode: exitCode ?? 2 };
  };

  try {
    await mkdir(state, { recursive: true });
    await cp(join(data, 'vms', id, 'vm.json'), join(state, 'vm.json'));
    await writeFile(join(state, 'vm.json'), '{damaged');
    await symlink(join(data, 'lima'), join(home, 'devvm/lima'));
    await look(run);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
};

const CHECKS: Record<string, () => Promise<void>> = {
  'makes a VM with its own copy, also with a devcontainer.json it can’t use': async () => {
    const made = await createVm({ folder, clone: true });

    assert.deepEqual(
      { folder: made.folder, running: made.running, clone: made.clone, network: made.network },
      { folder, running: true, clone: true, network: 'allowlist' },
    );
  },
  'runs commands in the copy and leaves the files here alone': async () => {
    assert.equal(await inVm('cat', 'cake.txt'), 'one');
    await inVm('sh', '-c', 'echo two > cake.txt');
    assert.equal(await Bun.file(join(folder, 'cake.txt')).text(), 'one\n');
    await gitInVm('checkout', '--quiet', 'cake.txt');
  },
  'sends a branch into the copy': async () => {
    await git('commit', '--quiet', '--allow-empty', '--message=From here');

    const { commit } = await sendToClone({ folder, from: 'main', branch: 'main' });

    assert.equal(commit, await git('rev-parse', 'main'));
    assert.equal(await gitInVm('rev-parse', 'refs/remotes/origin/main'), commit);
  },
  'brings commits back': async () => {
    const { name } = await requireVm(folder);

    await gitInVm('switch', '--quiet', '--create', 'ticket');
    await gitInVm('commit', '--quiet', '--allow-empty', '--message=From the VM');
    VmResults.fetch.parse(await fetchClone(folder));

    const remote = vmRemoteIn(await git(...LIST_REMOTES), name);

    assert.ok(remote, 'the repository has no remote for the VM');
    assert.equal(
      await git('rev-parse', `refs/remotes/${remote}/ticket`),
      await gitInVm('rev-parse', 'ticket'),
    );
  },
  'opens and closes a port': async () => {
    const port = freePort();

    const answers = () =>
      fetch(`http://127.0.0.1:${port}/cake.txt`).then(
        async (response) => response.ok && (await response.text()) === 'one\n',
        () => false,
      );

    await inVm(
      'sh',
      '-c',
      `setsid nohup python3 -m http.server ${port} --bind 127.0.0.1 > /dev/null 2>&1 < /dev/null &`,
    );
    await forwardPorts(folder, [port]);
    await until('an answer from the port', answers);
    await releasePorts(folder, [port]);
    await until('closing the port', async () => !(await answers()));
  },
  'names a blocked site and allows it': async () => {
    const reach = async () =>
      (await tryInVm('curl', '--silent', '--fail', '--max-time', '20', `https://${SITE.host}`))
        .exitCode === 0;

    const isListed = async () =>
      VmResults.blocked
        .parse(await blockedHosts(folder))
        .hosts.some(({ host, port }) => host === SITE.host && port === SITE.port);

    assert.equal(await reach(), false, `${SITE.host} wasn't blocked`);
    await until('the block in devvm’s log', isListed);
    await allowHost(folder, SITE);
    await until(`reaching ${SITE.host}`, reach);
    assert.equal(await isListed(), false, `${SITE.host} is still listed as blocked`);
  },
  'gives a login without the VM seeing it': async () => {
    const { placeholders, refused } = await giveVmLogins(folder, [LOGIN]);

    assert.deepEqual([...refused], []);
    assert.ok(placeholders.get(LOGIN.variable), 'the VM has no placeholder for the login');
    assert.ok(!(await inVm('bash', '-lc', 'env')).includes(LOGIN.value), 'the VM has the login');
  },
  'stops and starts, and says so in its SSH config': async () => {
    const before = await sshConfigTime();

    await stopVm(folder);
    assert.equal((await requireVm(folder)).running, false);

    const stopped = await sshConfigTime();

    assert.ok(stopped > before, 'stopping didn’t write the SSH config');
    assert.equal((await startVm(folder)).running, true);
    assert.ok((await sshConfigTime()) > stopped, 'starting didn’t write the SSH config');
    assert.equal(await gitInVm('branch', '--show-current'), 'ticket');
  },
  'doesn’t take a damaged VM for a deleted one': async () => {
    const { name } = await requireVm(folder);

    await withDamagedState(name, async (run) => {
      await assert.rejects(listVms(run, { folders: [folder] }), (error) =>
        String(error).includes(`${UNREADABLE_VM} ${name}`),
      );
    });
  },
  'refuses to delete changes that aren’t committed': async () => {
    await inVm('touch', 'unsaved.txt');
    await assert.rejects(removeVm(folder), /uncommitted/);
    await inVm('rm', 'unsaved.txt');
  },
  'refuses to delete them in a ticket’s worktree': async () => {
    await inVm('sh', '-c', 'echo /.worktrees/ >> .git/info/exclude');
    await gitInVm('worktree', 'add', '--quiet', '-b', 'other', WORKTREE);
    await inVm('touch', `${WORKTREE}/unsaved.txt`);
    assert.equal(await gitInVm('status', '--porcelain'), '');
    await assert.rejects(removeVm(folder), /uncommitted/);
    await gitInVm('worktree', 'remove', '--force', WORKTREE);
  },
  'deletes the VM': async () => {
    await removeVm(folder, { savesHistory: false });
    assert.equal(await findVm(folder), undefined);
  },
};

const cleanUp = async () => {
  const devvm = (...args: string[]) => execa('devvm', args, { cwd: folder, reject: false });

  await devvm(
    'rm',
    '--here',
    '--force',
    '--no-input',
    '--no-export',
    '--no-clone-check',
    '--no-worktree-check',
  );
  await devvm('secret', 'rm', `visor-login-${shortId(LOGIN.variable)}`, '--force', '--no-input');

  if (await findVm(folder)) {
    console.error(
      `The VM of ${folder} is still there. Delete it with devvm rm ${basename(folder)}.`,
    );

    return;
  }

  await rm(folder, { recursive: true, force: true });
};

process.once('SIGINT', () => {
  void cleanUp().finally(() => process.exit(130));
});

let failed = 0;

try {
  console.log((await execa('devvm', ['--version'])).stdout.trim());
  await makeRepository();

  for (const [name, check] of Object.entries(CHECKS)) {
    const started = performance.now();

    try {
      await check();
      console.log(`✓ ${name} (${((performance.now() - started) / 1000).toFixed(1)} s)`);
    } catch (error) {
      failed += 1;
      console.log(`✗ ${name}\n  ${error instanceof Error ? error.message : String(error)}`);

      if (!(await findVm(folder))) break;
    }
  }
} finally {
  await cleanUp();
}

if (failed) process.exit(1);

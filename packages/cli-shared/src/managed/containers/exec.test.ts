import { expect, it, mock } from 'bun:test';

import { execa } from 'execa';

import { runContainerExec } from './exec';
import type { ContainerRun } from './run';

it.each(['docker', 'devcontainer'] as const)(
  'supervises %s without interpolating argv or credentials',
  async (command) => {
    const run = mock<ContainerRun>().mockResolvedValue({ stdout: 'output', exitCode: 47 });
    const argv = ['sh', '-c', 'printf "%s" "$1"', 'command', 'two words; $(false)'];
    const input = 'secret\n//example.invalid/:_authToken=secret\n';

    expect(await runContainerExec(run, command, ['exec', 'workspace'], argv, { input })).toEqual({
      stdout: 'output',
      exitCode: 47,
    });

    const call = run.mock.calls[0];

    if (!call) throw new Error('Missing container command');

    const [executable, args, options] = call;

    expect(executable).toBe(command);
    expect(args.slice(0, 4)).toEqual(['exec', 'workspace', 'bash', '-c']);
    expect(args.slice(5)).toEqual(['managed-exec', '/dev/shm/managed-npmrc', ...argv]);
    expect(args.join(' ')).not.toContain('secret');
    expect(options).toEqual({ input, heartbeat: true });
  },
);

// Fake the container's session boundary and log group signals; the watchdog and traps run in real Bash.
const fakeContainer = (cancel?: string, disconnect = false, heartbeat = '') => {
  const run = mock<ContainerRun>(async (_command, args, options) => {
    const script = args[args.indexOf('-c') + 1];

    if (!script) throw new Error('Missing supervisor');

    const prelude = `
setsid() { exec "$@"; }
sleep() { :; }
rm() { printf 'removed %s\\n' "$*"; }
kill() {
  if [ "$2" = -- ]; then
    printf 'group %s\\n' "$1"
    target=$3
    builtin kill "$1" "$((-target))" 2>/dev/null
  else
    builtin kill "$@"
  fi
}
`;

    const child = execa(
      'bash',
      ['-c', prelude + heartbeat + script, ...args.slice(args.indexOf('-c') + 2)],
      {
        reject: false,
        stdin: 'pipe',
      },
    );

    child.stdin?.write(`${Buffer.from(options?.input ?? '').toString('base64')}\n`);

    if (cancel) child.stdin?.write(`${cancel}\n`);

    if (disconnect) child.stdin?.end();

    const result = await child;

    return { stdout: result.stdout, exitCode: result.exitCode ?? 2 };
  });

  return run;
};

it('preserves a normal nonzero exit and literal arguments', async () => {
  const result = await runContainerExec(
    fakeContainer(),
    'docker',
    ['exec'],
    ['sh', '-c', 'test "$1" = \'$HOME\' && exit 47', 'test', '$HOME'],
  );

  expect(result.exitCode).toBe(47);
  expect(result.stdout).not.toContain('group -KILL');
});

const stubborn = ['bash', '-c', 'trap "" TERM; exec sleep 30'];

it.each([
  ['INT', false, 130],
  ['TERM', false, 143],
  [undefined, true, 143],
] as const)('cleans up on signal=%s disconnect=%s', async (signal, disconnect, exitCode) => {
  const result = await runContainerExec(
    fakeContainer(signal, disconnect),
    'docker',
    ['exec'],
    stubborn,
  );

  expect(result.exitCode).toBe(exitCode);
  expect(result.stdout).toMatch(/group -TERM[\s\S]*group -KILL/);
});

it('cleans up once the heartbeat stops arriving', async () => {
  // oxlint-disable-next-line visor/comments -- the watcher's heartbeat interval, set in another module
  // The watcher's two-second wait for the next heartbeat, cut short; the first read keeps its wait.
  const quickHeartbeat = `
read() { if [ "$4" = message ]; then builtin read -r -t 0.1 message; else builtin read "$@"; fi; }
`;

  const result = await runContainerExec(
    fakeContainer(undefined, false, quickHeartbeat),
    'docker',
    ['exec'],
    stubborn,
  );

  expect(result.exitCode).toBe(143);
  expect(result.stdout).toMatch(/group -TERM[\s\S]*group -KILL/);
});

it.each([0, 47])(
  'delivers finite install input and removes the credential file on exit %s',
  async (code) => {
    const result = await runContainerExec(
      fakeContainer(),
      'docker',
      ['exec'],
      ['sh', '-c', `test "$(cat)" = secret || exit 99; exit ${code}`],
      { input: 'secret\n' },
    );

    expect(result.exitCode).toBe(code);
    expect(result.stdout).toContain('removed -f -- /dev/shm/managed-npmrc');
  },
);

it('removes install credentials after killing the cancelled command group', async () => {
  const result = await runContainerExec(fakeContainer('TERM'), 'docker', ['exec'], stubborn, {
    input: 'secret\n',
  });

  expect(result.exitCode).toBe(143);
  expect(result.stdout).toMatch(/group -KILL[\s\S]*removed -f -- \/dev\/shm\/managed-npmrc/);
});

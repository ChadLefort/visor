import { expect, it } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { capture, captureBytes, captureRecords } from './capture';

const sh = (script: string) => ['/bin/sh', '-c', script];

it('collects both streams and the exit code, with stdin closed by default', async () => {
  const result = await capture(sh('cat; printf out; printf err >&2; exit 3'));

  expect(result).toMatchObject({ code: 3, signal: null, ok: false, overLimit: false });
  expect(result.stdout).toBe('out');
  expect(result.stderr).toBe('err');
});

it('passes arguments through exactly, never through a shell', async () => {
  const awkward = ['a b', "c'd", '$HOME', '`x`', ';ls', '*'];
  const result = await capture(['/usr/bin/printf', '%s|', ...awkward]);

  expect(result.ok).toBe(true);
  expect(result.stdout).toBe(`${awkward.join('|')}|`);
});

it('feeds input, uses the folder and environment it is given, and can drop stderr', async () => {
  const result = await capture(sh('cat; pwd; printf "$PROBE"; printf noise >&2'), {
    input: 'in\n',
    cwd: '/',
    env: { PROBE: 'set' },
    stderr: 'ignore',
  });

  expect(result.stdout).toBe('in\n/\nset');
  expect(result.stderr).toBe('');
});

it('keeps bytes as they were printed', async () => {
  const { stdout } = await captureBytes(sh("printf 'a\\000b'"));

  expect([...stdout]).toEqual([97, 0, 98]);
});

it('stops a command that runs past its timeout or its signal', async () => {
  const timedOut = await capture(['/bin/sleep', '5'], { timeout: 50 });
  const controller = new AbortController();
  const aborted = capture(['/bin/sleep', '5'], { signal: controller.signal });

  controller.abort();

  expect(timedOut).toMatchObject({ ok: false, signal: 'SIGTERM' });
  expect(await aborted).toMatchObject({ ok: false, signal: 'SIGTERM' });
});

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);

    return true;
  } catch {
    return false;
  }
};

// A second is long past what a shell needs to set its trap or say its child's pid, even on a busy
// machine, so the stop always finds the command ready rather than racing its first line.
const SETTLED_MS = 1000;

it('never calls a stopped command ok, and kills one that ignores SIGTERM', async () => {
  const started = performance.now();

  const [shrugged, quit] = await Promise.all([
    capture(sh('trap "" TERM; exec sleep 30'), { timeout: SETTLED_MS }),
    capture(sh('trap "exit 0" TERM; while :; do sleep 0.05; done'), { timeout: SETTLED_MS }),
  ]);

  // The stop, then a second's grace before SIGKILL: far short of the 30 it would sleep. `exec` makes
  // the sleep the one process, still ignoring TERM, so SIGKILL is what ends it rather than the shell
  // seeing its child killed first and exiting 137 itself.
  expect(performance.now() - started).toBeLessThan(5000);
  expect(shrugged).toMatchObject({ ok: false, signal: 'SIGKILL' });
  expect(quit).toMatchObject({ ok: false, code: 0 });
});

it('stops what the command started along with it', async () => {
  const result = await capture(sh('sleep 30 & echo $!; wait'), { timeout: SETTLED_MS });
  const pid = Number(result.stdout.trim());

  expect(result.ok).toBe(false);
  expect(pid).toBeGreaterThan(0);
  // Signals land a moment after the stop, and a busy machine can hold the exit back, but well
  // short of the 30 seconds it would sleep.
  await eventually(() => !alive(pid), {
    timeout: 5000,
    message: 'The background sleep outlived its command.',
  });
});

it('answers soon after the command exits, even when something it started holds stdout', async () => {
  const started = performance.now();
  const result = await capture(sh('sleep 4 & printf done'));

  expect(performance.now() - started).toBeLessThan(2500);
  expect(result).toMatchObject({ ok: true, stdout: 'done' });
});

it('says when a stream went past the output limit', async () => {
  const over = await capture(sh('head -c 100000 /dev/zero; sleep 5'), { maxBuffer: 1000 });
  const exact = await capture(sh('head -c 1000 /dev/zero >&2'), { maxBuffer: 1000 });
  const past = await capture(sh('head -c 1001 /dev/zero >&2'), { maxBuffer: 1000 });

  expect(over).toMatchObject({ ok: false, overLimit: true, signal: 'SIGTERM' });
  expect(exact).toMatchObject({ ok: true, overLimit: false });
  expect(past).toMatchObject({ ok: false, overLimit: true });
});

it('rejects when the command cannot start', async () => {
  await expect(capture(['/nonexistent/visor-command'])).rejects.toThrow();
});

it('gives a command the environment as it is now, not as Visor started', async () => {
  process.env.VISOR_CAPTURE_PROBE = 'loaded after launch';

  try {
    const { stdout } = await capture(['sh', '-c', 'printf %s "$VISOR_CAPTURE_PROBE"']);

    expect(stdout).toBe('loaded after launch');
  } finally {
    delete process.env.VISOR_CAPTURE_PROBE;
  }
});

it('hands over each record of output bigger than any buffer whole, across chunks, keeping none', async () => {
  const records: string[] = [];
  let last = '';

  // 300,000 NUL-ended records of 70 bytes: about 21 MB, more than a captured read keeps.
  const result = await captureRecords(
    [
      process.execPath,
      '-e',
      "await Bun.write(Bun.stdout, Array.from({ length: 300000 }, (_, i) => `${String(i).padStart(7, '0')}-${'0'.repeat(62)}\\0`).join(''))",
    ],
    '\0',
    (record) => {
      if (records.length < 3) records.push(record);

      last = record;
    },
    { maxBuffer: 1024 },
  );

  expect(result).toMatchObject({ ok: true, overLimit: false, stdout: '' });
  expect(records.map((record) => record.slice(0, 7))).toEqual(['0000000', '0000001', '0000002']);
  expect(last).toBe(`0299999-${'0'.repeat(62)}`);
});

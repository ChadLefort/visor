import { afterEach, expect, it } from 'bun:test';
import { chmod, mkdir, mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { measured } from './metrics';
import type { Result } from './metrics';
import {
  launchScript,
  measureOnHost,
  phoneTransport,
  pollScript,
  preflightScript,
  readPoll,
  remoteOf,
  runScript,
  sshCommand,
} from './remote';
import type { Link, Ran, Remote } from './remote';

const SHA = '0c9e8fc72aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const UDID = '00008150-000204403C78401C';

const sh = async (args: string[], env?: Record<string, string>): Promise<Ran> => {
  const child = Bun.spawn(['/bin/sh', ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    ...(env ? { env } : {}),
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { stdout, stderr, code };
};

const LAUNCHCTL = String.raw`#!/bin/sh
d="$HOME/.launchd"
case "$1 $2" in
  "print gui/"*/*)
    test -e "$d/loaded" || exit 113
    printf '%s = {
	state = %s
	last exit code = %s
	program = /bin/sh
}
' "$2" "$(cat "$d/state")" "$(cat "$d/code")";;
  "print gui/"*) test ! -e "$d/no-gui";;
  "bootstrap "*)
    test -f "$3" || exit 5
    printf '%s' "$3" >"$d/plist-path"
    test ! -e "$d/refuse" || { echo 'Bootstrap failed: 5: Input/output error' >&2; exit 5; }
    cp "$3" "$d/plist"
    echo running >"$d/state"
    echo '(never exited)' >"$d/code"
    touch "$d/loaded";;
  "bootout "*) test -e "$d/loaded" || exit 3; rm "$d/loaded";;
  *) exit 64;;
esac
`;

const XCRUN = '#!/bin/sh\ncat "$HOME/.launchd/devices"\n';

const homes: string[] = [];

afterEach(async () => {
  await Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true })));
});

const result = (metrics = [measured('ios timing', 'ios: cold launch', 400)]): Result => ({
  contractVersion: 1,
  sha: SHA,
  dirty: false,
  sourceFingerprint: 'fingerprint',
  date: '2026-12-08T00:00:00.000Z',
  machine: {
    host: 'mac-m1.local',
    platform: 'iphonesimulator',
    arch: 'arm64',
    cpu: 'M1',
    cores: 8,
    memoryGB: 16,
    os: 'macOS',
    bun: '1.3.0',
    load: 1,
  },
  durationMs: 1000,
  runs: 1,
  metrics,
});

const devices = (connection: object, udid = UDID) =>
  JSON.stringify({ result: { devices: [{ properties: { hardware: { udid }, connection } }] } });

type Bench = {
  log: (lines: string) => Promise<void>;
  write: () => Promise<void>;
  end: (code: number) => Promise<void>;
  unload: () => Promise<void>;
};

const fakeHost = async (steps: ((bench: Bench) => Promise<void>)[] = []) => {
  const home = await mkdtemp(join(tmpdir(), 'visor-remote-'));
  const bin = join(home, '.bin');
  const launchd = join(home, '.launchd');
  const checkout = join(home, 'development/visor.ci');

  homes.push(home);
  await Promise.all([
    mkdir(bin),
    mkdir(launchd),
    mkdir(join(checkout, '.git'), { recursive: true }),
    mkdir(join(checkout, 'apps/app/perf/results'), { recursive: true }),
  ]);
  await Promise.all([
    Bun.write(join(bin, 'launchctl'), LAUNCHCTL),
    Bun.write(join(bin, 'xcrun'), XCRUN),
    Bun.write(join(launchd, 'devices'), devices({ transportType: 'wired' })),
  ]);
  await Promise.all([chmod(join(bin, 'launchctl'), 0o755), chmod(join(bin, 'xcrun'), 0o755)]);

  const env = { HOME: home, PATH: `${bin}:${process.env.PATH}` };
  const at = (name: string) => join(launchd, name);
  const pushed: string[][] = [];
  const pending = [...steps];

  const bench: Bench = {
    log: async (lines) => {
      const path = /StandardOutPath<\/key><string>([^<]+)/.exec(await Bun.file(at('plist')).text());
      const log = Bun.file(path![1]);

      await Bun.write(log, `${(await log.exists()) ? await log.text() : ''}${lines}\n`);
    },
    write: async () => {
      const written = join(checkout, 'apps/app/perf/results/run.json');
      // oxlint-disable-next-line visor/comments -- Linux filesystems can give both files the same mtime
      // The host finds the result by being newer than run.sh, and Linux can stamp both alike.
      const later = new Date(Date.now() + 60_000);

      await Bun.write(written, JSON.stringify(result()));
      await utimes(written, later, later);
    },
    end: async (code) => {
      await Bun.write(at('state'), 'not running');
      await Bun.write(at('code'), String(code));
    },
    unload: () => rm(at('loaded')),
  };

  const link: Link = {
    run: async (command) => {
      if (command[0] !== 'ssh') {
        pushed.push(command);

        return { stdout: '', stderr: '', code: 0 };
      }

      return sh(['-c', command.slice(command.indexOf('mac-m1') + 1).join(' ')], env);
    },
    wait: async () => {
      await pending.shift()?.(bench);
    },
  };

  return {
    home,
    link,
    pushed,
    at,
    set: (name: string, text = '') => Bun.write(at(name), text),
    loaded: () => Bun.file(at('loaded')).exists(),
    agentLeft: async () => Bun.file(await Bun.file(at('plist-path')).text()).exists(),
  };
};

const measure = async (link: Link, remote: Remote = { host: 'mac-m1' }, sha = SHA) => {
  const into = result([]);
  const progress: string[] = [];

  const failure = await measureOnHost(remote, sha, into, (line) => progress.push(line), link).then(
    () => undefined,
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );

  return { into, progress, failure };
};

it('accepts ssh host names, phone UDIDs and export names, and refuses anything a shell would read', () => {
  expect(remoteOf({ host: 'mac-m1', device: UDID })).toEqual({ host: 'mac-m1', device: UDID });
  expect(remoteOf({ host: 'ci@mac-m1.local' }).host).toBe('ci@mac-m1.local');
  expect(remoteOf({ host: 'mac-m1', realChat: "ticket's chat" }).realChat).toBe("ticket's chat");

  for (const host of ['-oProxyCommand=sh', 'mac m1', 'mac;rm', '']) {
    expect(() => remoteOf({ host })).toThrow("isn't an ssh host name");
  }

  expect(() => remoteOf({ host: 'mac-m1', device: '$(reboot)' })).toThrow("isn't a phone's UDID");
  expect(() => remoteOf({ host: 'mac-m1', realChat: 'a\nVISOR_RUN\ntouch INJECTED' })).toThrow(
    'control character',
  );
});

it('runs scripts on the host without prompting, as one word its login shell passes to sh', async () => {
  const command = sshCommand('mac-m1', `printf '%s|' "it's" "$((1 + 1))"`);

  expect(command.slice(0, 5)).toEqual(['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10']);
  expect((await sh(['-c', command.slice(command.indexOf('mac-m1') + 1).join(' ')])).stdout).toBe(
    "it's|2|",
  );
});

it('writes scripts sh can parse', async () => {
  const remote = { host: 'mac-m1', device: UDID, realChat: "ticket's" };

  for (const script of [
    preflightScript(remote),
    launchScript(remote, SHA),
    runScript(remote, SHA),
    pollScript(0),
  ]) {
    expect(await sh(['-n', '-c', script])).toMatchObject({ code: 0, stderr: '' });
  }
});

it('brings the result back named for the host, printing each progress line once, then unloads the job', async () => {
  const host = await fakeHost([
    (bench) => bench.log('bench: ios build 12.0s\nxcodebuild noise'),
    async (bench) => {
      await bench.log('bench: ios test 300.0s');
      await bench.write();
      await bench.end(0);
    },
  ]);

  const { into, progress, failure } = await measure(host.link);

  expect(failure).toBeUndefined();
  expect(into.machine.host).toBe('mac-m1');
  expect(into.metrics.map(({ name }) => name)).toEqual(['ios: cold launch']);
  expect(progress.filter((line) => line.startsWith('mac-m1: '))).toEqual([
    'mac-m1: bench: ios build 12.0s',
    'mac-m1: bench: ios test 300.0s',
  ]);
  expect(host.pushed).toHaveLength(1);
  expect(await host.loaded()).toBe(false);
  expect(await host.agentLeft()).toBe(false);
});

it('fails with the end of the log when the bench fails, keeping what it measured', async () => {
  const host = await fakeHost([
    async (bench) => {
      await bench.log('Warning: the phone locked\nxcodebuild test failed');
      await bench.write();
      await bench.end(2);
    },
  ]);

  const { into, failure } = await measure(host.link);

  expect(failure).toContain('failed (exit 2)');
  expect(failure).toContain('xcodebuild test failed');
  expect(into.metrics.map(({ name }) => name)).toEqual(['ios: cold launch']);
  expect(await host.loaded()).toBe(false);
  expect(await host.agentLeft()).toBe(false);
});

it('fails when the bench ends without a result', async () => {
  const host = await fakeHost([(bench) => bench.end(0)]);

  expect((await measure(host.link)).failure).toContain('failed (exit 0)');
  expect(await host.loaded()).toBe(false);
});

it("unloads the job and deletes its plist when launchd won't start it", async () => {
  const host = await fakeHost();

  await host.set('refuse');

  expect((await measure(host.link)).failure).toContain('Starting the bench on mac-m1 failed');
  expect(await host.agentLeft()).toBe(false);
});

it('stops when the job is unloaded on the host', async () => {
  const host = await fakeHost([(bench) => bench.unload()]);

  expect((await measure(host.link)).failure).toContain('was stopped');
  expect(await host.agentLeft()).toBe(false);
});

it('refuses a host that has no checkout, nobody at its screen, or a bench running, before pushing', async () => {
  const bare = await fakeHost();
  const headless = await fakeHost();
  const busy = await fakeHost();

  await rm(join(bare.home, 'development/visor.ci/.git'), { recursive: true });
  await headless.set('no-gui');
  await Promise.all([busy.set('loaded'), busy.set('state', 'running'), busy.set('code', '0')]);

  expect((await measure(bare.link)).failure).toContain('has no checkout');
  expect((await measure(headless.link)).failure).toContain('nobody logged in');
  expect((await measure(busy.link)).failure).toContain('already running a bench');
  expect(await busy.loaded()).toBe(true);
  expect([bare, headless, busy].flatMap(({ pushed }) => pushed)).toEqual([]);
});

it('unloads a job an earlier run left behind and runs', async () => {
  const host = await fakeHost([
    async (bench) => {
      await bench.write();
      await bench.end(0);
    },
  ]);

  await Promise.all([host.set('loaded'), host.set('state', 'not running'), host.set('code', '1')]);

  expect((await measure(host.link)).failure).toBeUndefined();
});

it('refuses a phone that is not on a cable to the host', async () => {
  const host = await fakeHost();

  await host.set('devices', devices({ transportType: 'localNetwork' }));

  expect((await measure(host.link, { host: 'mac-m1', device: UDID })).failure).toContain(
    "isn't on a cable",
  );
});

it("refuses a commit that isn't one", async () => {
  const host = await fakeHost();

  expect((await measure(host.link, { host: 'mac-m1' }, 'HEAD; reboot')).failure).toContain(
    "isn't a commit",
  );
});

it('fails on a host ssh cannot reach, and gives up on one it loses for good', async () => {
  const unreachable: Link = {
    run: async () => ({ stdout: '', stderr: 'Connection refused', code: 255 }),
    wait: async () => {},
  };

  expect((await measure(unreachable)).failure).toBe(
    "Can't reach mac-m1 over ssh: Connection refused",
  );

  let lost = false;

  const host = await fakeHost([
    async () => {
      lost = true;
    },
  ]);

  const flaky: Link = {
    run: (command) =>
      lost
        ? Promise.resolve({ stdout: '', stderr: 'timed out', code: 255 })
        : host.link.run(command),
    wait: host.link.wait,
  };

  expect((await measure(flaky)).failure).toBe('Lost mac-m1: timed out');
});

it('reads the job state, exit code and new log lines from a poll', () => {
  expect(readPoll('running\n(never exited)\nbench: ios build 12.0s\n')).toEqual({
    state: 'running',
    exitCode: undefined,
    log: 'bench: ios build 12.0s\n',
  });
  expect(readPoll('not running\n2\n')).toEqual({ state: 'not running', exitCode: 2, log: '' });
  expect(readPoll('gone\n').state).toBe('gone');
});

it('reads how the host reaches the phone', () => {
  expect(phoneTransport(devices({ transportType: 'wired' }), UDID.toLowerCase())).toBe('wired');
  expect(phoneTransport(devices({ transportType: 'localNetwork' }), UDID)).toBe('localNetwork');
  expect(phoneTransport(devices({}), UDID)).toBeUndefined();
  expect(phoneTransport(devices({ transportType: 'wired' }, 'another'), UDID)).toBeUndefined();
  expect(() => phoneTransport('{"result":{}}', UDID)).toThrow();
});

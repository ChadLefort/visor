import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { BENCH_APP, bytesIn, env, OPTIMIZED, xcodebuild } from './bench-build';
import { linkGhostty } from './ios-ghostty';
import { keptDerivedData, MAC_SIGNING, SIGNAL_EXITS } from './xcode';

const DERIVED = keptDerivedData('visor-mac-bench');
const APP = join(DERIVED, 'test/Build/Products/Debug/VisorMac.app');
const RELEASE = join(DERIVED, 'release/Build/Products/Release/VisorMac.app');

// oxlint-disable-next-line visor/comments -- menu bar height on a 2560x1440 display
// The owner's display is 2560x1440, which leaves this under the menu bar.
const WINDOW = '2560x1410';
const ITERATIONS = 5;

const build = () => {
  xcodebuild('VisorMac', 'build', [
    '-configuration',
    'Debug',
    '-destination',
    'platform=macOS',
    '-derivedDataPath',
    join(DERIVED, 'test'),
    ...BENCH_APP,
    ...OPTIMIZED,
    ...MAC_SIGNING,
    // oxlint-disable-next-line visor/comments -- hardened runtime library validation rejects frameworks signed by another team
    // A build signed without a team can't load the frameworks signed with one under the hardened
    // runtime, which the bench's build goes without.
    'ENABLE_HARDENED_RUNTIME=NO',
  ]);
  xcodebuild('VisorMac', 'build', [
    '-configuration',
    'Release',
    '-destination',
    'generic/platform=macOS',
    '-derivedDataPath',
    join(DERIVED, 'release'),
    'CODE_SIGNING_ALLOWED=NO',
  ]);
};

const read = (command: string[]) => {
  const ran = Bun.spawnSync(command, { env, stdout: 'pipe', stderr: 'pipe' });

  if (ran.exitCode !== 0) {
    throw new Error(`${command[0]} failed: ${ran.stderr.toString().trim()}`);
  }

  return ran.stdout.toString().trim();
};

const built = (key: string) =>
  read(['/usr/libexec/PlistBuddy', '-c', `Print :${key}`, join(APP, 'Contents/Info.plist')]);

const benchIdentity = () => {
  const identity = { id: built('CFBundleIdentifier'), keychain: built('VisorKeychainService') };

  if (!identity.id.includes('.bench.') || !identity.keychain.includes('bench')) {
    throw new Error(`${APP} is ${identity.id}, not Visor Bench. Run the build step first.`);
  }

  return identity;
};

type Identity = ReturnType<typeof benchIdentity>;

type Run = { server: string; chat: string; heavyChat: string; out: string };

const LAUNCH_MS = 600_000;

const quitApp = () => {
  Bun.spawnSync(['pkill', '-KILL', '-f', join(APP, 'Contents/MacOS/VisorMac')]);
};

const launch = async (scenario: string, run: Run, scratch: string, fresh: string) => {
  const out = join(scratch, `${scenario}-${crypto.randomUUID()}.json`);

  // oxlint-disable-next-line visor/comments -- macOS only brings an app forward when launched through LaunchServices
  // Through LaunchServices, as the Dock launches it: macOS brings an app to the front only then.
  const app = Bun.spawn(
    [
      'open',
      '-n',
      '-W',
      '-a',
      APP,
      '--args',
      '-VisorServer',
      run.server,
      '-VisorBench',
      scenario,
      '-VisorBenchOut',
      out,
      '-VisorBenchChat',
      run.chat,
      '-VisorBenchHeavyChat',
      run.heavyChat,
      '-captureFrame',
      WINDOW,
      '-VisorFresh',
      fresh,
      '-ApplePersistenceIgnoreState',
      'YES',
    ],
    { stdout: 'ignore', stderr: 'ignore' },
  );

  const late = setTimeout(quitApp, LAUNCH_MS);

  try {
    await app.exited;
  } finally {
    clearTimeout(late);
  }

  if (!(await Bun.file(out).exists())) {
    throw new Error(`Visor Bench wrote nothing for its ${scenario} script.`);
  }

  const report: unknown = await Bun.file(out).json();

  if (typeof report === 'object' && report !== null && 'failure' in report) {
    throw new Error(`Visor Bench's ${scenario} script failed: ${String(report.failure)}`);
  }

  return report;
};

const repeated = async (times: number, launchOnce: () => Promise<unknown>) => {
  const reports: unknown[] = [];

  for (let index = 0; index < times; index += 1) reports.push(await launchOnce());

  return reports;
};

const forget = ({ id, keychain }: Identity) => {
  Bun.spawnSync(['defaults', 'delete', id], { stdout: 'ignore', stderr: 'ignore' });
  // oxlint-disable-next-line visor/comments -- defaults delete leaves an empty plist behind
  // defaults leaves the domain's file behind, empty.
  rmSync(join(homedir(), 'Library/Preferences', `${id}.plist`), { force: true });
  Bun.spawnSync(['security', 'delete-generic-password', '-s', keychain], {
    stdout: 'ignore',
    stderr: 'ignore',
  });

  for (const kept of ['Caches', 'HTTPStorages', 'WebKit']) {
    rmSync(join(homedir(), 'Library', kept, id), { recursive: true, force: true });
  }

  // oxlint-disable-next-line visor/comments -- AppKit writes saved state here under -ApplePersistenceIgnoreState
  // Where -ApplePersistenceIgnoreState has AppKit write the window's state.
  rmSync(join(tmpdir(), `${id}.savedState`), { recursive: true, force: true });
};

const test = async (run: Run) => {
  const identity = benchIdentity();
  const scratch = mkdtempSync(join(tmpdir(), 'visor-mac-bench-'));
  const fresh = crypto.randomUUID();
  const start = (scenario: string) => () => launch(scenario, run, scratch, fresh);

  const cleanUp = () => {
    quitApp();
    forget(identity);
    rmSync(scratch, { recursive: true, force: true });
  };

  // oxlint-disable-next-line visor/comments -- open launches the app outside this process tree
  // The app isn't this process's child, so a signal that ends the bench has to quit it too.
  for (const [signal, code] of Object.entries(SIGNAL_EXITS)) {
    process.once(signal, () => {
      cleanUp();
      process.exit(code);
    });
  }

  try {
    // oxlint-disable-next-line visor/comments -- macOS checks a new binary on its first launch
    // The first launch after a build pays for macOS checking the new binary, and leaves the window
    // at the size the others open at.
    await launch('launch', run, scratch, fresh);

    const launches = await repeated(ITERATIONS, start('launch'));
    const idle = await launch('idle', run, scratch, fresh);
    const browse = await repeated(ITERATIONS, start('browse'));
    const frames = await launch('frames', run, scratch, fresh);

    writeFileSync(
      run.out,
      JSON.stringify({
        os: `macOS ${read(['sw_vers', '-productVersion'])}`,
        appBytes: bytesIn(RELEASE),
        launches,
        idle,
        browse,
        frames,
      }),
    );
  } finally {
    cleanUp();
  }
};

const USAGE = `Usage: bun tooling/ios/mac-bench.ts build
       bun tooling/ios/mac-bench.ts test --server origin --chat title --heavy-chat title --out file`;

const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    server: { type: 'string' },
    chat: { type: 'string' },
    'heavy-chat': { type: 'string' },
    out: { type: 'string' },
  },
});

const [command] = positionals;

if (command === 'build' && positionals.length === 1) {
  await linkGhostty();
  build();
} else if (
  command === 'test' &&
  positionals.length === 1 &&
  values.server &&
  values.chat &&
  values['heavy-chat'] &&
  values.out
) {
  await test({
    server: values.server,
    chat: values.chat,
    heavyChat: values['heavy-chat'],
    out: values.out,
  });
} else {
  console.error(USAGE);
  process.exit(2);
}

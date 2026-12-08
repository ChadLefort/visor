// The iPhone app's side of `bun run bench --only ios`, which runs it twice: `build` builds the UI
// tests and a Release app for its size, and `test` runs PerformanceTests against the bench's demo
// and prints one line of Apple's measurements, which the bench reads. A simulator run makes its own
// iPhone 17 and deletes it after. `--device <udid>` builds and runs on that phone instead. Both
// install Visor Bench (`apps/ios/Bench.xcconfig`), never over the Visor on the phone.
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { ROOT } from '../repo';
import { linkGhostty } from './ios-ghostty';
import {
  bootFully,
  IOS,
  keptDerivedData,
  pinnedRuntime,
  simctl,
  SIMULATOR_DEVICE,
  xcodeEnv,
} from './xcode';

const DERIVED = keptDerivedData('visor-ios-bench');
const APP = join(DERIVED, 'release/Build/Products/Release-iphoneos/Visor.app');
const FAILED_RESULTS = join(ROOT, 'test-results/ios-bench.xcresult');
const env = xcodeEnv();

const xcodebuild = (args: string[], extra: Record<string, string> = {}) => {
  const ran = Bun.spawnSync(
    [
      'xcodebuild',
      ...args,
      '-project',
      `${IOS}/Visor.xcodeproj`,
      '-scheme',
      'Visor',
      '-onlyUsePackageVersionsFromResolvedFile',
    ],
    { cwd: ROOT, env: { ...env, ...extra }, stdout: 'pipe', stderr: 'pipe' },
  );

  const log = `${ran.stdout.toString()}\n${ran.stderr.toString()}`;

  if (ran.exitCode !== 0) {
    const worth = log.split('\n').filter((line) => /error:|failed|\*\* .+ \*\*/i.test(line));

    throw new Error(`xcodebuild ${args[0]} failed:\n${worth.slice(-40).join('\n')}`);
  }
};

const BENCH_APP = ['-xcconfig', `${IOS}/Bench.xcconfig`];

// The UI tests drive the demo through launch arguments only a Debug build reads, so the tests build
// Debug with Release's optimization, which leaves DEBUG set.
const OPTIMIZED = ['SWIFT_OPTIMIZATION_LEVEL=-O', 'SWIFT_COMPILATION_MODE=wholemodule'];

const build = (device: string | undefined) => {
  xcodebuild([
    'build-for-testing',
    '-destination',
    device ? `id=${device}` : 'generic/platform=iOS Simulator',
    '-derivedDataPath',
    join(DERIVED, 'test'),
    ...BENCH_APP,
    ...(device ? ['-allowProvisioningUpdates'] : ['ARCHS=arm64']),
    ...OPTIMIZED,
  ]);
  // What a phone installs, before the App Store thins it, unsigned since nothing runs it.
  xcodebuild([
    'build',
    '-configuration',
    'Release',
    '-destination',
    'generic/platform=iOS',
    '-derivedDataPath',
    join(DERIVED, 'release'),
    'CODE_SIGNING_ALLOWED=NO',
  ]);
};

const bytesIn = (path: string): number =>
  readdirSync(path, { withFileTypes: true }).reduce((total, entry) => {
    const inner = join(path, entry.name);

    if (entry.isDirectory()) return total + bytesIn(inner);

    return total + (entry.isFile() ? statSync(inner).size : 0);
  }, 0);

type Run = {
  server: string;
  chat: string;
  reply: string;
  heavyChat: string;
  heavyReply: string;
  studyChat: string;
  studyReply: string;
  ticketChat: string;
  ticketReply: string;
  realChat?: string;
  realReply?: string;
  out: string;
  device?: string;
  header?: string;
};

const measure = (
  {
    server,
    chat,
    reply,
    heavyChat,
    heavyReply,
    studyChat,
    studyReply,
    ticketChat,
    ticketReply,
    realChat,
    realReply,
    header,
  }: Run,
  destination: string,
  results: string,
) => {
  xcodebuild(
    [
      'test-without-building',
      '-destination',
      `id=${destination}`,
      '-derivedDataPath',
      join(DERIVED, 'test'),
      '-only-testing:VisorUITests/PerformanceTests',
      ...BENCH_APP,
      '-resultBundlePath',
      results,
      '-parallel-testing-enabled',
      'NO',
    ],
    {
      TEST_RUNNER_VISOR_SERVER: server,
      TEST_RUNNER_VISOR_BENCH_CHAT: chat,
      TEST_RUNNER_VISOR_BENCH_REPLY: reply,
      TEST_RUNNER_VISOR_BENCH_HEAVY_CHAT: heavyChat,
      TEST_RUNNER_VISOR_BENCH_HEAVY_REPLY: heavyReply,
      TEST_RUNNER_VISOR_BENCH_STUDY_CHAT: studyChat,
      TEST_RUNNER_VISOR_BENCH_STUDY_REPLY: studyReply,
      TEST_RUNNER_VISOR_BENCH_TICKET_CHAT: ticketChat,
      TEST_RUNNER_VISOR_BENCH_TICKET_REPLY: ticketReply,
      ...(realChat && realReply
        ? {
            TEST_RUNNER_VISOR_BENCH_REAL_CHAT: realChat,
            TEST_RUNNER_VISOR_BENCH_REAL_REPLY: realReply,
          }
        : {}),
      ...(header ? { TEST_RUNNER_VISOR_DEMO_HEADER: header } : {}),
    },
  );

  const metrics = Bun.spawnSync(
    ['xcrun', 'xcresulttool', 'get', 'test-results', 'metrics', '--path', results, '--compact'],
    { env, stdout: 'pipe', stderr: 'pipe' },
  );

  if (metrics.exitCode !== 0) {
    throw new Error(`xcresulttool failed: ${metrics.stderr.toString().trim()}`);
  }

  return JSON.parse(metrics.stdout.toString()) as unknown;
};

const test = (run: Run) => {
  const scratch = mkdtempSync(join(tmpdir(), 'visor-ios-bench-'));
  const results = join(scratch, 'bench.xcresult');
  const runtime = run.device ? undefined : pinnedRuntime();

  if (!run.device && !runtime) {
    throw new Error(
      "The bench runs on iOS 27.2's first release, which this Mac doesn't have. Add it in Xcode's Components settings.",
    );
  }

  const simulator = runtime
    ? simctl(['create', `Visor bench ${process.pid}`, SIMULATOR_DEVICE, runtime.identifier])
    : undefined;

  let cleaned = false;

  const cleanUp = () => {
    if (cleaned) return;

    cleaned = true;

    if (simulator) simctl(['delete', simulator]);

    rmSync(scratch, { recursive: true, force: true });
  };

  // The bench stops its children with SIGTERM, which would otherwise leave the simulator behind.
  process.once('SIGTERM', () => {
    cleanUp();
    process.exit(143);
  });

  try {
    if (simulator) bootFully(simulator);

    const tests = measure(run, simulator ?? run.device ?? '', results);

    const destination = runtime
      ? { platform: 'iphonesimulator', name: 'iPhone 17 simulator', os: `iOS ${runtime.version}` }
      : { platform: 'iphoneos', name: `iPhone ${run.device}`, os: 'iOS' };

    writeFileSync(run.out, JSON.stringify({ destination, appBytes: bytesIn(APP), tests }));
  } catch (error) {
    if (existsSync(results)) {
      rmSync(FAILED_RESULTS, { recursive: true, force: true });
      renameSync(results, FAILED_RESULTS);
      console.error(`The failed run's results are in ${FAILED_RESULTS}.`);
    }

    throw error;
  } finally {
    cleanUp();
  }
};

const USAGE = `Usage: bun tooling/ios/ios-bench.ts build [--device udid]
       bun tooling/ios/ios-bench.ts test --server origin --chat title --reply text --heavy-chat title --heavy-reply text --study-chat title --study-reply text --ticket-chat title --ticket-reply text --out file [--real-chat title --real-reply text] [--device udid] [--header 'Name: value']`;

const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    device: { type: 'string' },
    server: { type: 'string' },
    chat: { type: 'string' },
    reply: { type: 'string' },
    'heavy-chat': { type: 'string' },
    'heavy-reply': { type: 'string' },
    'study-chat': { type: 'string' },
    'study-reply': { type: 'string' },
    'ticket-chat': { type: 'string' },
    'ticket-reply': { type: 'string' },
    'real-chat': { type: 'string' },
    'real-reply': { type: 'string' },
    out: { type: 'string' },
    header: { type: 'string' },
  },
});

const [command] = positionals;

if (command === 'build' && positionals.length === 1) {
  await linkGhostty();
  build(values.device);
} else if (
  command === 'test' &&
  positionals.length === 1 &&
  values.server &&
  values.chat &&
  values.reply &&
  values['heavy-chat'] &&
  values['heavy-reply'] &&
  values['study-chat'] &&
  values['study-reply'] &&
  values['ticket-chat'] &&
  values['ticket-reply'] &&
  values.out
) {
  test({
    server: values.server,
    chat: values.chat,
    reply: values.reply,
    heavyChat: values['heavy-chat'],
    heavyReply: values['heavy-reply'],
    studyChat: values['study-chat'],
    studyReply: values['study-reply'],
    ticketChat: values['ticket-chat'],
    ticketReply: values['ticket-reply'],
    realChat: values['real-chat'],
    realReply: values['real-reply'],
    out: values.out,
    device: values.device,
    header: values.header,
  });
} else {
  console.error(USAGE);
  process.exit(2);
}

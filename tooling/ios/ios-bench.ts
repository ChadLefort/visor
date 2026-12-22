// The iPhone app's side of `bun run bench --only ios`, which runs it twice: `build` builds the UI
// tests and a Release app for its size, and `test` runs PerformanceTests against the bench's demo
// and prints one line of Apple's measurements, which the bench reads. A simulator run makes its own
// iPhone 17 and deletes it after. `--device <udid>` builds and runs on that phone instead. Both
// install Visor Bench (`packages/apple/Bench.xcconfig`), never over the Visor on the phone.
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { ROOT } from '../repo';
import { BENCH_APP, bytesIn, env, OPTIMIZED, xcodebuild as runXcodebuild } from './bench-build';
import { linkGhostty } from './ios-ghostty';
import { bootFully, keptDerivedData, requirePinnedRuntime, withSimulators } from './xcode';

const DERIVED = keptDerivedData('visor-ios-bench');
const APP = join(DERIVED, 'release/Build/Products/Release-iphoneos/Visor.app');
const FAILED_RESULTS = join(ROOT, 'test-results/ios-bench.xcresult');

const xcodebuild = (action: string, args: string[], extra?: Record<string, string>) =>
  runXcodebuild('Visor', action, args, extra);

const build = (device: string | undefined) => {
  xcodebuild('build-for-testing', [
    '-destination',
    device ? `id=${device}` : 'generic/platform=iOS Simulator',
    '-derivedDataPath',
    join(DERIVED, 'test'),
    ...BENCH_APP,
    ...(device ? ['-allowProvisioningUpdates'] : ['ARCHS=arm64']),
    ...OPTIMIZED,
  ]);
  // What a phone installs, before the App Store thins it, unsigned since nothing runs it.
  xcodebuild('build', [
    '-configuration',
    'Release',
    '-destination',
    'generic/platform=iOS',
    '-derivedDataPath',
    join(DERIVED, 'release'),
    'CODE_SIGNING_ALLOWED=NO',
  ]);
};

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
    'test-without-building',
    [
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

type Destination = { platform: string; name: string; os: string };

const test = async (run: Run) => {
  const scratch = mkdtempSync(join(tmpdir(), 'visor-ios-bench-'));
  const results = join(scratch, 'bench.xcresult');
  const removeScratch = () => rmSync(scratch, { recursive: true, force: true });

  const record = (device: string, destination: Destination) => {
    const tests = measure(run, device, results);

    writeFileSync(run.out, JSON.stringify({ destination, appBytes: bytesIn(APP), tests }));
  };

  try {
    if (run.device) {
      record(run.device, { platform: 'iphoneos', name: `iPhone ${run.device}`, os: 'iOS' });
    } else {
      const runtime = requirePinnedRuntime('The bench runs');

      await withSimulators(
        [`Visor bench ${process.pid}`],
        runtime.identifier,
        async ([simulator]) => {
          bootFully(simulator);
          record(simulator, {
            platform: 'iphonesimulator',
            name: 'iPhone 17 simulator',
            os: `iOS ${runtime.version}`,
          });
        },
        removeScratch,
      );
    }
  } catch (error) {
    if (existsSync(results)) {
      rmSync(FAILED_RESULTS, { recursive: true, force: true });
      renameSync(results, FAILED_RESULTS);
      console.error(`The failed run's results are in ${FAILED_RESULTS}.`);
    }

    throw error;
  } finally {
    removeScratch();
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
  await test({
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

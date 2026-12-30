// oxlint-disable-next-line visor/comments -- xcodebuild runs the UI tests, on a simulator or a phone
// The iPhone app's side of `bun run bench --only ios`, which runs it twice: `build` builds the UI
// tests and a Release app for its size, and `test` runs PerformanceTests against the bench's demo
// and writes Apple's measurements to `--out`, which the bench reads. A simulator run makes its own
// iPhone 17 and deletes it after. `--device <udid>` builds and runs on that phone instead. Both
// install Visor Bench (`packages/apple/Bench.xcconfig`), never over the Visor on the phone.
import { existsSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { z } from 'zod';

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
  chats: Record<string, string>;
  out: string;
  device?: string;
  header?: string;
};

const measure = ({ server, chats, header }: Run, destination: string, results: string) => {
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
      ...Object.fromEntries(
        Object.entries(chats).map(([name, value]) => [`TEST_RUNNER_VISOR_BENCH_${name}`, value]),
      ),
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
      record(run.device, { platform: 'iphoneos', name: 'iPhone', os: 'iOS' });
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
       bun tooling/ios/ios-bench.ts test --server origin --chats file --out file [--device udid] [--header 'Name: value']

--chats names a JSON file whose entries reach the tests as VISOR_BENCH_<name>: CHAT and REPLY, with
HEAVY_, STUDY_, TICKET_ and, for a real chat, REAL_ ones beside them`;

const { positionals, values } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    device: { type: 'string' },
    server: { type: 'string' },
    chats: { type: 'string' },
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
  values.chats &&
  values.out
) {
  await test({
    server: values.server,
    chats: z.record(z.string(), z.string()).parse(await Bun.file(values.chats).json()),
    out: values.out,
    device: values.device,
    header: values.header,
  });
} else {
  console.error(USAGE);
  process.exit(2);
}

// The iPhone app's snapshot tests, `bun run ios:snapshots [--update]`: key screens drawn from VisorKit's
// fixtures and compared with the reference images in apps/ios/VisorSnapshotTests/__Snapshots__. They
// draw on one simulator, pinned here, which each run makes, sets to dark, and deletes after.
// `--update` draws the references again; check each changed image before committing.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { git, ROOT } from './repo';
import { appWarnings, IOS, xcodeEnv } from './xcode';

const DEVICE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';
// iOS 27.2's first release. Another 27.2 build ships for newer phones, so the build decides.
const RUNTIME_BUILD = '24B8117';
const REFERENCES = `${IOS}/VisorSnapshotTests/__Snapshots__`;
// Where a failed comparison leaves the image it drew, beside its reference, to look at.
const FAILURES = `${ROOT}/test-results/ios-snapshots`;
const env = xcodeEnv();

const simctl = (args: string[]) => {
  const ran = Bun.spawnSync(['xcrun', 'simctl', ...args], { env, stdout: 'pipe', stderr: 'pipe' });

  if (ran.exitCode !== 0)
    throw new Error(`simctl ${args[0]} failed: ${ran.stderr.toString().trim()}`);

  return ran.stdout.toString().trim();
};

const Runtimes = z.object({
  runtimes: z.array(
    z.object({ identifier: z.string(), buildversion: z.string(), isAvailable: z.boolean() }),
  ),
});

const pinnedRuntime = () =>
  Runtimes.parse(JSON.parse(simctl(['list', 'runtimes', '--json']))).runtimes.find(
    (runtime) => runtime.isAvailable && runtime.buildversion === RUNTIME_BUILD,
  );

// The test results, failures and compiler errors, without the build's command lines around them.
const worthShowing = /error:|warning:|failed|passed|recorded|Test run|↳|\*\* .+ \*\*/i;

const show = (log: string) =>
  console.log(
    log
      .split('\n')
      .filter((line) => worthShowing.test(line))
      .join('\n'),
  );

const xcodebuild = (action: string, device: string, derived: string, update: boolean) => {
  const ran = Bun.spawnSync(
    [
      'xcodebuild',
      action,
      '-project',
      `${IOS}/Visor.xcodeproj`,
      '-scheme',
      'VisorSnapshots',
      '-destination',
      `id=${device}`,
      '-derivedDataPath',
      derived,
      '-onlyUsePackageVersionsFromResolvedFile',
      '-parallel-testing-enabled',
      'NO',
    ],
    {
      cwd: ROOT,
      env: {
        ...env,
        TEST_RUNNER_VISOR_SNAPSHOTS: '1',
        TEST_RUNNER_SNAPSHOT_ARTIFACTS: FAILURES,
        ...(update ? { TEST_RUNNER_SNAPSHOT_TESTING_RECORD: 'all' } : {}),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  return { exitCode: ran.exitCode ?? 1, log: `${ran.stdout.toString()}\n${ran.stderr.toString()}` };
};

const prepare = (device: string) => {
  simctl(['boot', device]);
  simctl(['ui', device, 'appearance', 'dark']);
};

const run = (device: string, derived: string, update: boolean) => {
  const built = xcodebuild('build-for-testing', device, derived, update);

  if (built.exitCode !== 0) {
    show(built.log);

    return built.exitCode;
  }

  const warnings = appWarnings(built.log);

  if (warnings.length) {
    console.log([...warnings, 'The build has warnings, which count as errors.'].join('\n'));

    return 1;
  }

  rmSync(FAILURES, { recursive: true, force: true });

  const tested = xcodebuild('test-without-building', device, derived, update);

  show(tested.log);

  if (!update && tested.exitCode !== 0) console.log(`The images that differ are in ${FAILURES}.`);

  if (update)
    console.log(git(ROOT, ['status', '--short', '--', REFERENCES]) || 'No reference changed.');

  if (!update) return tested.exitCode;

  // Recording fails each test it records, so an update fails only on its other issues.
  const count = (text: string) => tested.log.split(text).length - 1;

  return count('recorded an issue') > count('Automatically recorded snapshot') ? 1 : 0;
};

const snapshots = (update: boolean) => {
  const runtime = pinnedRuntime();

  if (!runtime) {
    console.error(
      `The snapshots draw on iOS 27.2 (${RUNTIME_BUILD}), which this Mac doesn't have. Add it in Xcode's Components settings.`,
    );

    return 1;
  }

  const scratch = mkdtempSync(join(tmpdir(), 'visor-snapshots-'));
  const device = simctl(['create', `Visor snapshots ${process.pid}`, DEVICE, runtime.identifier]);

  try {
    prepare(device);

    return run(device, `${scratch}/derived`, update);
  } finally {
    simctl(['delete', device]);
    rmSync(scratch, { recursive: true, force: true });
  }
};

const args = process.argv.slice(2);

if (args.some((arg) => arg !== '--update')) {
  console.error('Usage: bun run ios:snapshots [--update]');
  process.exit(2);
}

process.exit(snapshots(args.includes('--update')));

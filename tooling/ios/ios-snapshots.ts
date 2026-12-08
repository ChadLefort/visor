import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { git, ROOT } from '../repo';
import { linkGhostty } from './ios-ghostty';
import {
  appWarnings,
  IOS,
  requirePinnedRuntime,
  simctl,
  withSimulators,
  xcodebuildArgs,
  xcodeEnv,
} from './xcode';

const REFERENCES = `${IOS}/VisorSnapshotTests/__Snapshots__`;
const FAILURES = `${ROOT}/test-results/ios-snapshots`;
const env = xcodeEnv();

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
      ...xcodebuildArgs(action, 'VisorSnapshots', [
        '-destination',
        `id=${device}`,
        '-derivedDataPath',
        derived,
        '-parallel-testing-enabled',
        'NO',
      ]),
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

  if (update) {
    console.log(git(ROOT, ['status', '--short', '--', REFERENCES]) || 'No reference changed.');
  }

  if (!update) return tested.exitCode;

  // Recording fails each test it records, so an update fails only on its other issues.
  const count = (text: string) => tested.log.split(text).length - 1;

  return count('recorded an issue') > count('Automatically recorded snapshot') ? 1 : 0;
};

const snapshots = async (update: boolean) => {
  const runtime = requirePinnedRuntime('The snapshots draw');
  const scratch = mkdtempSync(join(tmpdir(), 'visor-snapshots-'));
  const removeScratch = () => rmSync(scratch, { recursive: true, force: true });

  try {
    return await withSimulators(
      [`Visor snapshots ${process.pid}`],
      runtime.identifier,
      async ([device]) => {
        prepare(device);

        return run(device, `${scratch}/derived`, update);
      },
      removeScratch,
    );
  } finally {
    removeScratch();
  }
};

const args = process.argv.slice(2);

if (args.some((arg) => arg !== '--update')) {
  console.error('Usage: bun run ios:snapshots [--update]');
  process.exit(2);
}

await linkGhostty();

process.exit(await snapshots(args.includes('--update')));

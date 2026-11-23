// The iPhone app's snapshot tests, `bun run ios:snapshots [--update]`: key screens drawn from VisorKit's
// fixtures and compared with the reference images in apps/ios/VisorSnapshotTests/__Snapshots__. They
// draw on one simulator, pinned here, which each run makes, sets to dark with Reduce Motion on, and
// deletes after. `--update` draws the references again; check each changed image before committing.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { z } from 'zod';

import { git, ROOT } from './repo';
import { analyzeSwift } from './swiftlint';
import { appWarnings, IOS, IOS_SWIFT_FOLDERS, swiftFiles, xcodeEnv } from './xcode';

const DEVICE = 'com.apple.CoreSimulator.SimDeviceType.iPhone-17';
// iOS 27.2's first release. Another 27.2 build ships for newer phones, so the build decides.
const RUNTIME_BUILD = '24B8117';
const REFERENCES = `${IOS}/VisorSnapshotTests/__Snapshots__`;
// The app's Swift that the snapshot run compiles. VisorKit's and the terminal's tests, which it
// doesn't, have their analyzer pass in `bun run test:swift`.
const ANALYZED = IOS_SWIFT_FOLDERS.filter((folder) => !folder.endsWith('UITests'));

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
const worthShowing = /error:|warning:|failed|passed|recorded|Test run|\*\* .+ \*\*/i;

const snapshots = async (update: boolean) => {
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
    simctl(['boot', device]);
    simctl(['ui', device, 'appearance', 'dark']);
    simctl([
      'spawn',
      device,
      'defaults',
      'write',
      'com.apple.Accessibility',
      'ReduceMotionEnabled',
      '-bool',
      'true',
    ]);

    const ran = Bun.spawnSync(
      [
        'xcodebuild',
        'test',
        '-project',
        `${IOS}/Visor.xcodeproj`,
        '-scheme',
        'VisorSnapshots',
        '-destination',
        `id=${device}`,
        '-derivedDataPath',
        `${scratch}/derived`,
        '-onlyUsePackageVersionsFromResolvedFile',
        '-parallel-testing-enabled',
        'NO',
      ],
      {
        cwd: ROOT,
        env: {
          ...env,
          TEST_RUNNER_VISOR_SNAPSHOTS: '1',
          ...(update ? { TEST_RUNNER_SNAPSHOT_TESTING_RECORD: 'all' } : {}),
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const log = `${ran.stdout.toString()}\n${ran.stderr.toString()}`;

    console.log(
      log
        .split('\n')
        .filter((line) => worthShowing.test(line))
        .join('\n'),
    );
    await Bun.write(`${scratch}/build.log`, log);

    // Recording fails each test it records, so an update passes once the build has.
    const built = !/\*\* (TEST )?BUILD FAILED \*\*/.test(log);
    const tested = update ? (built ? 0 : 1) : (ran.exitCode ?? 1);
    const warned = appWarnings(log).length > 0;

    if (warned) console.log('The build has warnings, which count as errors.');

    if (update)
      console.log(git(ROOT, ['status', '--short', '--', REFERENCES]) || 'No reference changed.');

    if (!built) return 1;

    const analyzed = await analyzeSwift(await swiftFiles(ANALYZED), `${scratch}/build.log`);

    return tested || analyzed || (warned ? 1 : 0);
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

process.exit(await snapshots(args.includes('--update')));

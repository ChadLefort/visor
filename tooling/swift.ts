// Swift format, lint, and test runner (`bun tooling/swift.ts format [--check | --staged] | lint | test | fetch`).
// Skips on machines without Xcode so `bun run check` still passes there.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { SKIPPED } from './check/check-output';
import { linkGhostty } from './ios/ios-ghostty';
import { analyzeSwift, fetchSwiftLint, lintSwift } from './ios/swiftlint';
import type { AnalyzedModule } from './ios/swiftlint';
import {
  appWarnings,
  bootFully,
  GHOSTTY_PACKAGE as GHOSTTY,
  IOS,
  IOS_SWIFT_DIRECTORIES,
  pinnedRuntime,
  simctl,
  SIMULATOR_DEVICE,
  SIMULATOR_RUNTIME_BUILD,
  swiftFiles,
  WHISPER_PACKAGE as WHISPER,
  xcodeEnv,
} from './ios/xcode';
import { git, ROOT } from './repo';

const env = xcodeEnv();

const xcrun = (args: string[]) =>
  Bun.spawnSync(['xcrun', ...args], { cwd: ROOT, env, stdout: 'pipe', stderr: 'pipe' });

const available = () =>
  process.platform === 'darwin' && xcrun(['--find', 'swift-format']).exitCode === 0;

const staged = () =>
  (git(ROOT, ['diff', '--cached', '--name-only', '--diff-filter=ACMR']) ?? '')
    .split('\n')
    .filter(
      (file) =>
        file.endsWith('.swift') &&
        IOS_SWIFT_DIRECTORIES.some((directory) => file.startsWith(`${directory}/`)),
    );

const run = (args: string[]) => {
  const ran = Bun.spawnSync(args, { cwd: ROOT, env, stdout: 'inherit', stderr: 'inherit' });

  return ran.exitCode ?? 1;
};

const format = async (mode: string | undefined) => {
  const files = mode === '--staged' ? staged() : await swiftFiles();

  if (!files.length) return 0;

  if (mode !== '--check') {
    const code = run(['xcrun', 'swift-format', 'format', '--in-place', '--parallel', ...files]);

    if (mode === '--staged' && code === 0) git(ROOT, ['add', '--', ...files]);

    return code;
  }

  const unformatted = files.filter((file) => {
    const formatted = xcrun(['swift-format', 'format', file]);

    return (
      formatted.exitCode !== 0 ||
      formatted.stdout.toString() !== readFileSync(`${ROOT}/${file}`, 'utf8')
    );
  });

  for (const file of unformatted) console.log(relative(ROOT, `${ROOT}/${file}`));

  if (unformatted.length) {
    console.log(
      `${unformatted.length} Swift files need formatting. Run bun run swift:format to fix them.`,
    );
  }

  return unformatted.length ? 1 : 0;
};

const lint = async () => {
  const files = await swiftFiles();
  const formatted = run(['xcrun', 'swift-format', 'lint', '--strict', '--parallel', ...files]);
  const linted = await lintSwift(files);

  return formatted || linted;
};

const compilerOutput = /: (error|warning|note):/;

const showBuildFailure = (log: string, what: string) => {
  const lines = log.split('\n');
  // The compiler colours its words even into a pipe.
  const diagnostics = lines.filter((line) => compilerOutput.test(Bun.stripANSI(line)));

  console.log((diagnostics.length ? diagnostics : lines.slice(-30)).join('\n'));
  console.log(`${what} didn't build.`);
};

// Fresh scratch build produces verbose compiler arguments required by SwiftLint's analyzer.
const testPackage = async (path: string) => {
  const scratch = mkdtempSync(join(tmpdir(), 'visor-swift-'));
  const build = ['--package-path', path, '--scratch-path', `${scratch}/build`];

  try {
    const built = xcrun(['swift', 'build', '--build-tests', '-v', ...build]);
    const log = `${built.stdout.toString()}\n${built.stderr.toString()}`;

    if (built.exitCode !== 0) {
      showBuildFailure(log, path);

      return built.exitCode ?? 1;
    }

    const warnings = appWarnings(log);

    if (warnings.length) {
      console.log(warnings.join('\n'));
      console.log(`${path} built with warnings, which count as errors.`);

      return 1;
    }

    await Bun.write(`${scratch}/build.log`, log);

    // The manifest builds nothing into the package, so the analyzer can't read it.
    const files = (await swiftFiles([path]))
      .filter((file) => !file.endsWith('/Package.swift'))
      .map((file) => join(ROOT, file));

    return (
      run(['xcrun', 'swift', 'test', '--skip-build', ...build]) ||
      (await analyzeSwift([{ files, log: `${scratch}/build.log` }]))
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

const PACKAGES = [`${IOS}/VisorKit`, GHOSTTY, WHISPER];

const isAppSwift = (file: string) =>
  file.startsWith(`${ROOT}/${IOS}/`) &&
  !PACKAGES.some((path) => file.startsWith(`${ROOT}/${path}/`));

const xcodebuild = (action: string, scheme: string, device: string, derived: string) => [
  'xcodebuild',
  action,
  '-project',
  `${IOS}/Visor.xcodeproj`,
  '-scheme',
  scheme,
  '-destination',
  `id=${device}`,
  '-derivedDataPath',
  derived,
  '-onlyUsePackageVersionsFromResolvedFile',
];

// oxlint-disable-next-line visor/comments -- which Xcode schemes hold which tests
// The UI tests are in the Visor scheme, the snapshot tests and the hosted unit tests in their own.
// Only the hosted unit tests run here; the others need demos or the pinned look, which
// `bun run ios:ui` and `bun run ios:snapshots` set up.
const SCHEMES = ['Visor', 'VisorSnapshots', 'VisorTests'];

// oxlint-disable-next-line visor/comments -- why the app's steps spawn asynchronously
// A signal's handler waits for a synchronous spawn to end, minutes for a build, so the app's steps run
// asynchronously and the handler can stop the one running.
let appStep: ReturnType<typeof Bun.spawn> | undefined;

const buildApp = async (scheme: string, device: string, derived: string) => {
  const built = Bun.spawn(xcodebuild('build-for-testing', scheme, device, derived), {
    cwd: ROOT,
    env,
    stdout: 'pipe',
    stderr: 'pipe',
  });

  appStep = built;

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(built.stdout).text(),
    new Response(built.stderr).text(),
    built.exited,
  ]);

  return { exitCode, log: `${stdout}\n${stderr}` };
};

const testBuiltApp = (device: string, derived: string) => {
  appStep = Bun.spawn(
    [
      ...xcodebuild('test-without-building', 'VisorTests', device, derived),
      '-parallel-testing-enabled',
      'NO',
    ],
    { cwd: ROOT, env, stdout: 'inherit', stderr: 'inherit' },
  );

  return appStep.exited;
};

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

// Checks warnings explicitly since swiftc lets some concurrency warnings through warnings-as-errors.
const testApp = async () => {
  const runtime = pinnedRuntime();

  if (!runtime) {
    console.log(
      `The app's tests run on iOS 27.2 (${SIMULATOR_RUNTIME_BUILD}), which this Mac doesn't have. Add it in Xcode's Components settings.`,
    );

    return 1;
  }

  const scratch = mkdtempSync(join(tmpdir(), 'visor-ios-'));
  let device: string | undefined;
  let cleaned = false;

  const cleanUp = () => {
    if (cleaned) return;

    cleaned = true;
    appStep?.kill();

    try {
      if (device) simctl(['delete', device]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  };

  // oxlint-disable-next-line visor/comments -- a signal skips finally
  // Ctrl-C or a timeout's SIGTERM ends Bun without running finally, which would leave the
  // simulator behind, booted once the tests start, at about 6 GB.
  const stop = () => {
    try {
      cleanUp();
    } finally {
      process.exit(130);
    }
  };

  for (const signal of SIGNALS) process.once(signal, stop);

  try {
    device = simctl(['create', `Visor tests ${process.pid}`, SIMULATOR_DEVICE, runtime.identifier]);

    let log = '';

    for (const scheme of SCHEMES) {
      const built = await buildApp(scheme, device, `${scratch}/derived`);

      log += built.log;

      if (built.exitCode !== 0) {
        showBuildFailure(built.log, `The ${scheme} scheme`);

        return built.exitCode;
      }
    }

    const warnings = appWarnings(log);

    if (warnings.length) {
      console.log(warnings.join('\n'));
      console.log('The app built with warnings, which count as errors.');

      return 1;
    }

    const modules = await appModules(log, scratch);
    const built = new Set(modules.flatMap(({ files }) => files));

    const unbuilt = (
      await swiftFiles(IOS_SWIFT_DIRECTORIES.filter((path) => !PACKAGES.includes(path)))
    )
      .map((file) => join(ROOT, file))
      .filter((file) => !built.has(file));

    if (unbuilt.length) {
      console.log(unbuilt.map((file) => relative(ROOT, file)).join('\n'));
      console.log("These files aren't in any target the build logged, so nothing checks them.");

      return 1;
    }

    const analyzed = await analyzeSwift(modules);

    if (analyzed !== 0) return analyzed;

    bootFully(device);

    return await testBuiltApp(device, `${scratch}/derived`);
  } finally {
    for (const signal of SIGNALS) process.off(signal, stop);

    cleanUp();
  }
};

const appModules = async (log: string, scratch: string) => {
  const calls = new Map<string, string>();

  for (const line of log.split('\n')) {
    const name = line.includes('builtin-SwiftDriver')
      ? line.match(/ -module-name (\S+) /)?.[1]
      : undefined;

    if (name && !calls.has(name)) calls.set(name, line);
  }

  const modules: AnalyzedModule[] = [];

  for (const [name, call] of calls) {
    const list = call.match(/ @(\S+\.SwiftFileList)/)?.[1];

    if (!list) throw new Error(`${name}'s compiler call names no file list.`);

    const files = (await Bun.file(list).text()).split('\n').filter(isAppSwift);

    if (!files.length) continue;

    await Bun.write(`${scratch}/${name}.log`, `${call}\n`);
    modules.push({ files, log: `${scratch}/${name}.log` });
  }

  return modules;
};

const test = async () => {
  const kit = await testPackage(`${IOS}/VisorKit`);

  await linkGhostty();

  return kit || (await testPackage(GHOSTTY)) || (await testPackage(WHISPER)) || (await testApp());
};

const [command, mode] = process.argv.slice(2);

if (!available()) {
  console.log(
    `swift ${command} ${SKIPPED} swift-format needs Xcode, which this machine doesn't have.`,
  );
  process.exit(0);
}

if (command === 'format') process.exit(await format(mode));

if (command === 'lint') process.exit(await lint());

if (command === 'test') process.exit(await test());

if (command === 'fetch') {
  console.log(await fetchSwiftLint());
  process.exit(0);
}

console.error('Usage: bun tooling/swift.ts format [--check | --staged] | lint | test | fetch');
process.exit(2);

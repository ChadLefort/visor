// The iPhone app's Swift checks, with the swift-format that ships with Xcode and the pinned SwiftLint:
// `bun tooling/swift.ts format [--check | --staged]`, `lint`, `test` and `fetch`. On a machine
// without Xcode each says it skipped, as the desktop type check does, so `bun run check` still passes there.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { SKIPPED } from './check-output';
import { git, ROOT } from './repo';
import { type AnalyzedModule, analyzeSwift, fetchSwiftLint, lintSwift } from './swiftlint';
import {
  appWarnings,
  GHOSTTY_PACKAGE as GHOSTTY,
  IOS,
  IOS_SWIFT_FOLDERS,
  swiftFiles,
  xcodeEnv,
} from './xcode';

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
        IOS_SWIFT_FOLDERS.some((folder) => file.startsWith(`${folder}/`)),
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

  if (unformatted.length)
    console.log(
      `${unformatted.length} Swift files need formatting. Run bun run swift:format to fix them.`,
    );

  return unformatted.length ? 1 : 0;
};

const lint = async () => {
  const files = await swiftFiles();
  const formatted = run(['xcrun', 'swift-format', 'lint', '--strict', '--parallel', ...files]);
  const linted = await lintSwift(files);

  return formatted || linted;
};

const compilerOutput = /: (error|warning|note):/;

/** A failed build's compiler errors, or the end of its log for a failure outside the compiler. */
const showBuildFailure = (log: string, what: string) => {
  const lines = log.split('\n');
  // The compiler colours its words even into a pipe.
  const diagnostics = lines.filter((line) => compilerOutput.test(Bun.stripANSI(line)));

  console.log((diagnostics.length ? diagnostics : lines.slice(-30)).join('\n'));
  console.log(`${what} didn't build.`);
};

/**
 * Builds a package and its tests from scratch, runs the tests, then SwiftLint's analyzer rule. A
 * fresh build is what makes the verbose log name every file's compiler arguments for the analyzer.
 */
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

// SwiftPM builds and analyzes these with their tests; the app's modules are the rest of the Swift.
const PACKAGES = [`${IOS}/VisorKit`, GHOSTTY];

const isAppSwift = (file: string) =>
  file.startsWith(`${ROOT}/${IOS}/`) &&
  !PACKAGES.some((path) => file.startsWith(`${ROOT}/${path}/`));

// The UI tests are in the Visor scheme and the snapshot tests in their own. libghostty-vt is built
// for arm64 alone, and nothing here runs, so it builds for any arm64 simulator, unsigned.
const buildApp = (scheme: string, derived: string) => {
  const built = Bun.spawnSync(
    [
      'xcodebuild',
      'build-for-testing',
      '-project',
      `${IOS}/Visor.xcodeproj`,
      '-scheme',
      scheme,
      '-destination',
      'generic/platform=iOS Simulator',
      '-derivedDataPath',
      derived,
      '-onlyUsePackageVersionsFromResolvedFile',
      'ARCHS=arm64',
      'CODE_SIGNING_ALLOWED=NO',
    ],
    { cwd: ROOT, env, stdout: 'pipe', stderr: 'pipe' },
  );

  return { exitCode: built.exitCode ?? 1, log: `${built.stdout}\n${built.stderr}` };
};

/**
 * Builds the app and every target of it from scratch, failing on a warning, since the compiler lets
 * some concurrency ones through its warnings-as-errors, then runs SwiftLint's analyzer over each
 * module with the compiler call Xcode logged for it.
 */
const testApp = async () => {
  const scratch = mkdtempSync(join(tmpdir(), 'visor-ios-'));

  try {
    let log = '';

    for (const scheme of ['Visor', 'VisorSnapshots']) {
      const built = buildApp(scheme, `${scratch}/derived`);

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

    const unbuilt = (await swiftFiles(IOS_SWIFT_FOLDERS.filter((path) => !PACKAGES.includes(path))))
      .map((file) => join(ROOT, file))
      .filter((file) => !built.has(file));

    if (unbuilt.length) {
      console.log(unbuilt.map((file) => relative(ROOT, file)).join('\n'));
      console.log("These files aren't in any target the build logged, so nothing checks them.");

      return 1;
    }

    return await analyzeSwift(modules);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
};

/**
 * Each module the build compiled app Swift into, with its compiler call, which names its files in a
 * file list beside the build.
 */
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

// VisorKit's and the terminal's tests run on this Mac, then the app builds for a simulator.
const test = async () => {
  const kit = await testPackage(`${IOS}/VisorKit`);

  if (!existsSync(`${ROOT}/${GHOSTTY}/ghostty-vt.xcframework`)) {
    console.log(
      `The terminal package and the app need ${GHOSTTY}/ghostty-vt.xcframework, which git ignores. Run bun run ios:ghostty to build it.`,
    );

    return 1;
  }

  return kit || (await testPackage(GHOSTTY)) || (await testApp());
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

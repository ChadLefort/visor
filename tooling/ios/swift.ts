// Swift format, lint, and test runner (`bun tooling/ios/swift.ts format [--check | --staged] | lint | test | fetch`).
// Skips on machines without Xcode so `bun run check` still passes there.
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';

import { skippedLine } from '@visor/shared/build/skipped';

import { git, ROOT, stagedFiles } from '../repo';
import { linkGhostty } from './ios-ghostty';
import { analyzeSwift, fetchSwiftLint, lintSwift } from './swiftlint';
import type { AnalyzedModule } from './swiftlint';
import {
  appWarnings,
  bootFully,
  GHOSTTY_PACKAGE as GHOSTTY,
  MAC_SIGNING,
  requirePinnedRuntime,
  SWIFT_DIRECTORIES,
  swiftFiles,
  VISORKIT,
  WHISPER_PACKAGE as WHISPER,
  withSimulators,
  xcodebuildArgs,
  xcodeEnv,
} from './xcode';

const env = xcodeEnv();

const xcrun = (args: string[], stdin?: string) =>
  Bun.spawnSync(['xcrun', ...args], {
    cwd: ROOT,
    env,
    stdin: stdin === undefined ? 'ignore' : Buffer.from(stdin),
    stdout: 'pipe',
    stderr: 'pipe',
  });

const available = () =>
  process.platform === 'darwin' && xcrun(['--find', 'swift-format']).exitCode === 0;

const isOurSwift = (file: string) =>
  file.endsWith('.swift') &&
  SWIFT_DIRECTORIES.some((directory) => file.startsWith(`${directory}/`));

const run = (args: string[]) => {
  const ran = Bun.spawnSync(args, { cwd: ROOT, env, stdout: 'inherit', stderr: 'inherit' });

  return ran.exitCode ?? 1;
};

const needsFormatting = (file: string, source: string) => {
  const formatted = xcrun(['swift-format', 'format', '--assume-filename', file], source);

  return formatted.exitCode !== 0 || formatted.stdout.toString() !== source;
};

const stagedSource = (file: string) => {
  const source = git(ROOT, ['show', `:${file}`]);

  if (source === undefined) throw new Error(`Git could not read the staged ${file}.`);

  return source;
};

const formatStaged = () => {
  const { whole, partial } = stagedFiles(ROOT, isOurSwift);
  const blocked = partial.filter((file) => needsFormatting(file, stagedSource(file)));

  for (const file of blocked) {
    console.error(
      `${file} needs formatting but has unstaged changes; formatting it would commit them.`,
    );
  }

  const code = whole.length
    ? run(['xcrun', 'swift-format', 'format', '--in-place', '--parallel', ...whole])
    : 0;

  if (whole.length && code === 0) git(ROOT, ['add', '--', ...whole]);

  return code || (blocked.length ? 2 : 0);
};

const unformattedFiles = (files: string[]) => {
  const copy = mkdtempSync(join(tmpdir(), 'visor-swift-format-'));

  try {
    for (const file of ['.swift-format', ...files]) cpSync(join(ROOT, file), join(copy, file));

    const copies = files.map((file) => join(copy, file));

    const { exitCode, stderr } = xcrun([
      'swift-format',
      'format',
      '--in-place',
      '--parallel',
      ...copies,
    ]);

    if (exitCode !== 0) throw new Error(`swift-format failed: ${stderr.toString()}`);

    return files.filter(
      (file) => readFileSync(join(ROOT, file), 'utf8') !== readFileSync(join(copy, file), 'utf8'),
    );
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
};

const format = async (mode: string | undefined) => {
  if (mode === '--staged') return formatStaged();

  const files = await swiftFiles();

  if (!files.length) return 0;

  if (mode !== '--check') {
    return run(['xcrun', 'swift-format', 'format', '--in-place', '--parallel', ...files]);
  }

  const unformatted = unformattedFiles(files);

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
const testPackage = async (path: string, scratch: string): Promise<AnalyzedModule | undefined> => {
  const build = ['--package-path', path, '--scratch-path', `${scratch}/build`];
  const built = xcrun(['swift', 'build', '--build-tests', '-v', ...build]);
  const output = `${built.stdout.toString()}\n${built.stderr.toString()}`;

  if (built.exitCode !== 0) {
    showBuildFailure(output, path);

    return undefined;
  }

  const warnings = appWarnings(output);

  if (warnings.length) {
    console.log(warnings.join('\n'));
    console.log(`${path} built with warnings, which count as errors.`);

    return undefined;
  }

  const log = `${scratch}/build.log`;

  await Bun.write(log, output);

  if (run(['xcrun', 'swift', 'test', '--skip-build', ...build]) !== 0) return undefined;

  // The manifest builds nothing into the package, so the analyzer can't read it.
  const files = (await swiftFiles([path]))
    .filter((file) => !file.endsWith('/Package.swift'))
    .map((file) => join(ROOT, file));

  return { files, log };
};

const PACKAGES = [VISORKIT, GHOSTTY, WHISPER];

const isAppSwift = (file: string) =>
  isOurSwift(relative(ROOT, file)) && !PACKAGES.some((path) => file.startsWith(`${ROOT}/${path}/`));

const xcodebuild = (action: string, scheme: string, destination: string, derived: string) => [
  'xcodebuild',
  ...xcodebuildArgs(action, scheme, ['-destination', destination, '-derivedDataPath', derived]),
];

// oxlint-disable-next-line visor/comments -- which Xcode schemes hold which tests
// The UI tests are in the Visor scheme, the snapshot tests and the hosted unit tests in their own.
// Only the hosted unit tests run here; the others need demos or the pinned look, which
// `bun run ios:ui` and `bun run ios:snapshots` set up.
const SCHEMES = ['Visor', 'VisorSnapshots', 'VisorTests'];

// oxlint-disable-next-line visor/comments -- why the app's steps spawn asynchronously
// A signal's handler waits for a synchronous spawn to end, minutes for a build, so the app's steps run
// asynchronously and the handler can stop the ones running.
const buildApp = async (args: string[], signal: AbortSignal) => {
  const built = Bun.spawn(args, { cwd: ROOT, env, signal, stdout: 'pipe', stderr: 'pipe' });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(built.stdout).text(),
    new Response(built.stderr).text(),
    built.exited,
  ]);

  return { exitCode, log: `${stdout}\n${stderr}` };
};

const testBuiltApp = (device: string, derived: string, signal: AbortSignal) =>
  Bun.spawn(
    [
      ...xcodebuild('test-without-building', 'VisorTests', `id=${device}`, derived),
      '-parallel-testing-enabled',
      'NO',
    ],
    { cwd: ROOT, env, signal, stdout: 'inherit', stderr: 'inherit' },
  ).exited;

// Checks warnings explicitly since swiftc lets some concurrency warnings through warnings-as-errors.
const testApp = async (
  device: string,
  scratch: string,
  signal: AbortSignal,
): Promise<AnalyzedModule[] | undefined> => {
  const derived = `${scratch}/derived`;
  let log = '';

  const builds = [
    ...SCHEMES.map((scheme) => ({
      scheme,
      args: xcodebuild('build-for-testing', scheme, `id=${device}`, derived),
    })),
    {
      scheme: 'VisorMac',
      args: [...xcodebuild('build', 'VisorMac', 'platform=macOS', derived), ...MAC_SIGNING],
    },
  ];

  for (const { scheme, args } of builds) {
    const built = await buildApp(args, signal);

    log += built.log;

    if (built.exitCode !== 0) {
      showBuildFailure(built.log, `The ${scheme} scheme`);

      return undefined;
    }
  }

  const warnings = appWarnings(log);

  if (warnings.length) {
    console.log(warnings.join('\n'));
    console.log('The app built with warnings, which count as errors.');

    return undefined;
  }

  const modules = await appModules(log, scratch);
  const built = new Set(modules.flatMap(({ files }) => files));

  const unbuilt = (await swiftFiles(SWIFT_DIRECTORIES.filter((path) => !PACKAGES.includes(path))))
    .map((file) => join(ROOT, file))
    .filter((file) => !built.has(file));

  if (unbuilt.length) {
    console.log(unbuilt.map((file) => relative(ROOT, file)).join('\n'));
    console.log("These files aren't in any target the build logged, so nothing checks them.");

    return undefined;
  }

  bootFully(device);

  return (await testBuiltApp(device, derived, signal)) === 0 ? modules : undefined;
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

const testPackages = async (scratch: string) => {
  const modules: AnalyzedModule[] = [];

  for (const path of PACKAGES) {
    if (path === GHOSTTY) await linkGhostty();

    const module = await testPackage(path, `${scratch}/${basename(path)}`);

    if (!module) return undefined;

    modules.push(module);
  }

  return modules;
};

const test = async () => {
  const runtime = requirePinnedRuntime("The app's tests run");
  const scratch = mkdtempSync(join(tmpdir(), 'visor-swift-'));
  const stopping = new AbortController();

  const stop = () => {
    stopping.abort();
    rmSync(scratch, { recursive: true, force: true });
  };

  try {
    const packages = await testPackages(scratch);

    if (!packages) return 1;

    return await withSimulators(
      [`Visor tests ${process.pid}`],
      runtime.identifier,
      async ([device]) => {
        const app = await testApp(device, scratch, stopping.signal);

        return app ? analyzeSwift([...packages, ...app], stopping.signal) : 1;
      },
      stop,
    );
  } finally {
    stop();
  }
};

const [command, mode] = process.argv.slice(2);

if (!available()) {
  console.log(
    skippedLine(`swift ${command}`, "swift-format needs Xcode, which this machine doesn't have."),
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

console.error('Usage: bun tooling/ios/swift.ts format [--check | --staged] | lint | test | fetch');
process.exit(2);

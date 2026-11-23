// SwiftLint for the iPhone app, pinned to one release's portable macOS build and the SHA-256 GitHub
// lists for it. Each checkout fetches it once into its git-ignored .cache folder; nothing installs it.
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { ROOT } from './repo';
import { IOS, xcodeEnv } from './xcode';

const VERSION = '0.65.1';
const SHA256 = 'c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0';
const RELEASE = `https://github.com/realm/SwiftLint/releases/download/${VERSION}/portable_swiftlint.zip`;
const BINARY = `${ROOT}/.cache/swiftlint/${VERSION}/swiftlint`;
const CONFIG = `${IOS}/.swiftlint.yml`;

const FETCH_SWIFTLINT = 'bun run swift:lint:fetch';

const unzip = (zip: string, into: string) =>
  Bun.spawnSync(['unzip', '-q', zip, 'swiftlint', '-d', into], { stdout: 'pipe', stderr: 'pipe' });

/** The pinned SwiftLint's path, fetched and checked first when this checkout doesn't have it. */
export const fetchSwiftLint = async () => {
  if (existsSync(BINARY)) return BINARY;

  const reply = await fetch(RELEASE);

  if (!reply.ok) throw new Error(`GitHub answered ${reply.status} for SwiftLint ${VERSION}.`);

  const zip = await reply.arrayBuffer();
  const digest = new Bun.CryptoHasher('sha256').update(zip).digest('hex');

  if (digest !== SHA256)
    throw new Error(`SwiftLint ${VERSION}'s download has SHA-256 ${digest}, not ${SHA256}.`);

  const scratch = mkdtempSync(join(tmpdir(), 'swiftlint-'));

  try {
    await Bun.write(`${scratch}/swiftlint.zip`, zip);

    const unzipped = unzip(`${scratch}/swiftlint.zip`, scratch);

    if (unzipped.exitCode !== 0)
      throw new Error(`unzip failed: ${unzipped.stderr.toString().trim()}`);

    mkdirSync(dirname(BINARY), { recursive: true });
    renameSync(`${scratch}/swiftlint`, BINARY);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  return BINARY;
};

const swiftlint = async (args: string[]) => {
  let binary: string;

  try {
    binary = await fetchSwiftLint();
  } catch (error) {
    console.error(
      `Couldn't fetch SwiftLint ${VERSION}: ${error instanceof Error ? error.message : error}`,
    );
    console.error(`Run ${FETCH_SWIFTLINT} to fetch it again.`);

    return 1;
  }

  const ran = Bun.spawnSync([binary, ...args, '--strict', '--quiet', '--config', CONFIG], {
    cwd: ROOT,
    env: xcodeEnv(),
    stdout: 'inherit',
    stderr: 'inherit',
  });

  return ran.exitCode ?? 1;
};

/** Lints `files` with the rules in apps/ios/.swiftlint.yml. */
export const lintSwift = (files: string[]) => swiftlint(['lint', ...files]);

/**
 * Runs the analyzer rules, unused declarations and imports, over `files`. They need each file's
 * compiler arguments, which SwiftLint reads from `log`: a full, verbose build's output. The log
 * names files by absolute path, and SwiftLint skips any it can't match there without a word.
 */
export const analyzeSwift = (files: string[], log: string) =>
  swiftlint(['analyze', '--compiler-log-path', log, ...files.map((file) => join(ROOT, file))]);

// SwiftLint for the iPhone app, pinned to one release's portable macOS build and the SHA-256 GitHub
// lists for it. Each checkout fetches it once into its git-ignored .cache folder; nothing installs it.
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { z } from 'zod';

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

const swiftlint = async (args: string[], output: 'inherit' | 'pipe' = 'inherit') => {
  let binary: string;

  try {
    binary = await fetchSwiftLint();
  } catch (error) {
    console.error(
      `Couldn't fetch SwiftLint ${VERSION}: ${error instanceof Error ? error.message : error}`,
    );
    console.error(`Run ${FETCH_SWIFTLINT} to fetch it again.`);

    return undefined;
  }

  // Piped output keeps SwiftLint's summary, which counts the files it read.
  const quiet = output === 'inherit' ? ['--quiet'] : [];

  return Bun.spawnSync([binary, ...args, '--strict', ...quiet, '--config', CONFIG], {
    cwd: ROOT,
    env: xcodeEnv(),
    stdout: output,
    stderr: output,
  });
};

/** Lints `files` with the rules in apps/ios/.swiftlint.yml. */
export const lintSwift = async (files: string[]) =>
  (await swiftlint(['lint', ...files]))?.exitCode ?? 1;

const readJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const Findings = z.array(
  z.object({
    file: z.string(),
    line: z.number(),
    character: z.number().nullable(),
    reason: z.string(),
  }),
);

/** One module's Swift files, by absolute path, and a log of the compiler call that built them. */
export type AnalyzedModule = { files: string[]; log: string };

/**
 * Runs the analyzer rule for unused declarations over each module. It needs each file's compiler
 * arguments, which SwiftLint reads from the module's log, and it skips any file it can't match there
 * without a word. A file built into several modules, like Shared's, has an unused declaration only
 * when every one of them reports it, since each module uses its own part of the file.
 */
export const analyzeSwift = async (modules: AnalyzedModule[]) => {
  const builtInto = new Map<string, number>();
  const reported = new Map<string, number>();

  for (const { files, log } of modules) {
    if (!files.length) {
      console.log(`${log} names no Swift files to analyze.`);

      return 1;
    }

    for (const file of files) builtInto.set(file, (builtInto.get(file) ?? 0) + 1);

    const ran = await swiftlint(
      ['analyze', '--reporter', 'json', '--compiler-log-path', log, ...files],
      'pipe',
    );

    if (!ran) return 1;

    const findings = Findings.safeParse(readJson(ran.stdout?.toString() ?? ''));
    const read = Number(ran.stderr?.toString().match(/ in (\d+) files?\./)?.[1] ?? 0);

    if (!findings.success) {
      console.log(ran.stderr?.toString());
      console.log(`SwiftLint's analyzer failed for ${log}.`);

      return 1;
    }

    if (read !== files.length) {
      console.log(`SwiftLint's analyzer read ${read} of ${files.length} files with ${log}.`);

      return 1;
    }

    for (const { file, line, character, reason } of findings.data) {
      const finding = `${relative(ROOT, file)}:${line}:${character ?? 1}: error: ${reason}`;

      reported.set(finding, (reported.get(finding) ?? 0) + 1);
    }
  }

  const unused = [...reported].filter(
    ([finding, count]) => count === builtInto.get(`${ROOT}/${finding.split(':')[0]}`),
  );

  for (const [finding] of unused) console.log(finding);

  return unused.length ? 1 : 0;
};

import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { z } from 'zod';

import { ROOT } from '../repo';
import { xcodeEnv } from './xcode';

const VERSION = '0.65.1';
const SHA256 = 'c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0';
const RELEASE = `https://github.com/realm/SwiftLint/releases/download/${VERSION}/portable_swiftlint.zip`;
const BINARY = `${ROOT}/.cache/swiftlint/${VERSION}/swiftlint`;
const CONFIG = '.swiftlint.yml';

const FETCH_SWIFTLINT = 'bun run swift:lint:fetch';

const unzip = (zip: string, into: string) =>
  Bun.spawnSync(['unzip', '-q', zip, 'swiftlint', '-d', into], { stdout: 'pipe', stderr: 'pipe' });

export const fetchSwiftLint = async () => {
  if (existsSync(BINARY)) return BINARY;

  const reply = await fetch(RELEASE);

  if (!reply.ok) throw new Error(`GitHub answered ${reply.status} for SwiftLint ${VERSION}.`);

  const zip = await reply.arrayBuffer();
  const digest = new Bun.CryptoHasher('sha256').update(zip).digest('hex');

  if (digest !== SHA256) {
    throw new Error(`SwiftLint ${VERSION}'s download has SHA-256 ${digest}, not ${SHA256}.`);
  }

  const scratch = mkdtempSync(join(tmpdir(), 'swiftlint-'));

  try {
    await Bun.write(`${scratch}/swiftlint.zip`, zip);

    const unzipped = unzip(`${scratch}/swiftlint.zip`, scratch);

    if (unzipped.exitCode !== 0) {
      throw new Error(`unzip failed: ${unzipped.stderr.toString().trim()}`);
    }

    mkdirSync(dirname(BINARY), { recursive: true });
    renameSync(`${scratch}/swiftlint`, BINARY);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }

  return BINARY;
};

const swiftlint = async (args: string[], output: 'inherit' | 'pipe', signal?: AbortSignal) => {
  let binary: string;

  try {
    binary = await fetchSwiftLint();
  } catch (error) {
    console.error(
      `Couldn't fetch SwiftLint ${VERSION}: ${error instanceof Error ? error.message : String(error)}`,
    );
    console.error(`Run ${FETCH_SWIFTLINT} to fetch it again.`);

    return undefined;
  }

  // Piped output keeps SwiftLint's summary, which counts the files it read.
  const quiet = output === 'inherit' ? ['--quiet'] : [];

  const ran = Bun.spawn([binary, ...args, '--strict', ...quiet, '--config', CONFIG], {
    cwd: ROOT,
    env: xcodeEnv(),
    signal,
    stdout: output,
    stderr: output,
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(ran.stdout).text(),
    new Response(ran.stderr).text(),
    ran.exited,
  ]);

  return { stdout, stderr, exitCode };
};

export const lintSwift = async (files: string[]) =>
  (await swiftlint(['lint', ...files], 'inherit'))?.exitCode ?? 1;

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

export type AnalyzedModule = { files: string[]; log: string };

const findingsIn = async ({ files, log }: AnalyzedModule, signal: AbortSignal) => {
  if (!files.length) {
    console.log(`${log} names no Swift files to analyze.`);

    return undefined;
  }

  const ran = await swiftlint(
    ['analyze', '--reporter', 'json', '--compiler-log-path', log, ...files],
    'pipe',
    signal,
  );

  if (!ran) return undefined;

  const findings = Findings.safeParse(readJson(ran.stdout));
  const read = Number(ran.stderr.match(/ in (\d+) files?\./)?.[1] ?? 0);

  if (!findings.success) {
    console.log(ran.stderr);
    console.log(`SwiftLint's analyzer failed for ${log}.`);

    return undefined;
  }

  if (read !== files.length) {
    console.log(`SwiftLint's analyzer read ${read} of ${files.length} files with ${log}.`);

    return undefined;
  }

  return findings.data;
};

/**
 * Runs the analyzer rule for unused declarations over each module. It needs each file's compiler
 * arguments, which SwiftLint reads from the module's log, and it skips any file it can't match there
 * without a word. A file built into several modules, like Shared's, has an unused declaration only
 * when every one of them reports it, since each module uses its own part of the file.
 */
export const analyzeSwift = async (modules: AnalyzedModule[], signal: AbortSignal) => {
  const builtInto = new Map<string, number>();
  const reported = new Map<string, number>();

  for (const file of modules.flatMap(({ files }) => files)) {
    builtInto.set(file, (builtInto.get(file) ?? 0) + 1);
  }

  for (const findings of await Promise.all(modules.map((module) => findingsIn(module, signal)))) {
    if (!findings) return 1;

    for (const { file, line, character, reason } of findings) {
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

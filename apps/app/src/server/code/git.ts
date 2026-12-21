import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { MAX_CODE_FILE_BYTES, MAX_CODE_FILE_SIZE } from '@visor/shared/code/code';
import type { CodeBlame, CodeHead } from '@visor/shared/code/code';
import { RequestError } from '@visor/shared/responses';
import { LRUCache } from 'lru-cache';

import { captureBytes } from '~/server/processes/capture';
import { gitCommand, gitEnvironment } from '~/server/processes/git';

import { findGitLocations, openCodeFile } from './files/code-access';
import { BINARY_SNIFF_BYTES } from './files/text-encoding';

const GIT_TIMEOUT_MS = 5000;

type GitFailure = 'over-limit' | 'answered' | 'busy';

// A repository's own config can name commands to run. These only read commits, so nothing here
// touches the working tree or its clean filters, and neither read asks for a textconv. A partial
// clone would fetch a missing object from whatever its config names, so that's off too.
const runGit = async (
  directory: string,
  args: string[],
): Promise<{ stdout: Uint8Array } | { failed: GitFailure }> => {
  const result = await captureBytes(gitCommand(['--literal-pathspecs', ...args]), {
    cwd: directory,
    env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' },
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: MAX_CODE_FILE_BYTES,
  }).catch(() => undefined);

  if (result?.ok) return { stdout: result.stdout };

  if (result?.overLimit) return { failed: 'over-limit' };

  return { failed: result?.signal === null ? 'answered' : 'busy' };
};

const gitBusy = () => new RequestError('unavailable', 'Git could not answer in time.');

const OVER_LIMIT = `This file was over ${MAX_CODE_FILE_SIZE} in HEAD, so it is not compared.`;

// oxlint-disable-next-line visor/comments
// `HEAD:./path` resolves from the current directory rather than the repository root.
const inHead = (path: string) => `HEAD:./${path}`;

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

const HEX_OID = /^[a-f0-9]{40,64}$/;

const readHeadOid = async (directory: string) => {
  const root = await realpath(directory).catch(() => undefined);

  if (!root) return undefined;

  const locations = await findGitLocations(root).catch(() => undefined);

  if (!locations) return undefined;

  const head = (await readFile(join(locations.gitDir, 'HEAD'), 'utf8').catch(() => '')).trim();

  if (HEX_OID.test(head)) return `${locations.repoRoot}\0${head}`;

  if (!head.startsWith('ref: ')) return undefined;

  const ref = head.slice(5).trim();

  const loose = (await readFile(join(locations.commonDir, ref), 'utf8').catch(() => '')).trim();

  if (HEX_OID.test(loose)) return `${locations.repoRoot}\0${loose}`;

  return undefined;
};

// oxlint-disable-next-line visor/comments -- lru-cache rejects zero sizes
const headTextCache = new LRUCache<string, CodeHead>({
  maxSize: 8 * 1024 * 1024,
  sizeCalculation: (head) => ('text' in head ? head.text.length * 2 + 128 : 128),
});

const blameCache = new LRUCache<string, CodeBlame>({ max: 512 });

export const readHeadText = async (directory: string, path: string): Promise<CodeHead> => {
  (await openCodeFile(directory, path)).close();

  const headKey = await readHeadOid(directory);
  const cacheKey = headKey ? `${headKey}\0${path}` : undefined;
  const cached = cacheKey ? headTextCache.get(cacheKey) : undefined;

  if (cached) return cached;

  const read = await runGit(directory, ['cat-file', 'blob', inHead(path)]);

  if ('failed' in read) {
    if (read.failed === 'over-limit') {
      const result: CodeHead = { unavailable: OVER_LIMIT };

      if (cacheKey) headTextCache.set(cacheKey, result);

      return result;
    }

    if (read.failed === 'answered') {
      const result: CodeHead = { unavailable: 'This file is not in HEAD.' };

      if (cacheKey) headTextCache.set(cacheKey, result);

      return result;
    }

    throw gitBusy();
  }

  const result: CodeHead = read.stdout.subarray(0, BINARY_SNIFF_BYTES).includes(0)
    ? { unavailable: 'This file was binary in HEAD, so it is not compared.' }
    : { text: decode(read.stdout) };

  if (cacheKey) headTextCache.set(cacheKey, result);

  return result;
};

const COMMIT = /^([a-f0-9]{40,64}) /;

// Git's porcelain format: the commit, a line for each field, then the line itself after a tab.
const parseBlame = (output: string): CodeBlame => {
  const [first = '', ...rest] = output.split('\n');

  const field = (name: string) =>
    rest.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1);

  const commit = COMMIT.exec(first)?.[1];
  const seconds = Number(field('author-time'));

  if (!commit || !Number.isFinite(seconds)) {
    throw new RequestError('unavailable', 'Git returned an unexpected blame.');
  }

  return {
    commit,
    author: field('author') ?? '',
    date: new Date(seconds * 1000).toISOString(),
    subject: field('summary') ?? '',
  };
};

const blameFailure = (failed: GitFailure, line: number) => {
  switch (failed) {
    case 'over-limit':
      return new RequestError('invalid-request', OVER_LIMIT);
    case 'answered':
      return new RequestError('invalid-request', `HEAD has no line ${line} of this file.`);
    case 'busy':
      return gitBusy();
  }
};

export const blameHeadLine = async (
  directory: string,
  path: string,
  line: number,
): Promise<CodeBlame> => {
  (await openCodeFile(directory, path)).close();

  const headKey = await readHeadOid(directory);
  const cacheKey = headKey ? `${headKey}\0${path}\0${line}` : undefined;
  const cached = cacheKey ? blameCache.get(cacheKey) : undefined;

  if (cached) return cached;

  const size = await runGit(directory, ['cat-file', '-s', inHead(path)]);

  if ('failed' in size) throw blameFailure(size.failed, line);

  if (Number(decode(size.stdout)) > MAX_CODE_FILE_BYTES) {
    throw new RequestError('invalid-request', OVER_LIMIT);
  }

  const blame = await runGit(directory, [
    'blame',
    '--porcelain',
    '--no-textconv',
    `-L${line},${line}`,
    'HEAD',
    '--',
    path,
  ]);

  if ('failed' in blame) throw blameFailure(blame.failed, line);

  const parsed = parseBlame(decode(blame.stdout));

  if (cacheKey) blameCache.set(cacheKey, parsed);

  return parsed;
};

import type { CodeBlame, CodeHead } from '@visor/shared/code/code';
import { WorkflowControlError } from '@visor/shared/responses';

import { MAX_FILE_BYTES, MAX_FILE_SIZE } from '~/server/code/files/revision';
import { captureBytes } from '~/server/processes/capture';
import { gitCommand, gitEnvironment } from '~/server/processes/git';

import { openCodeFile } from './files/code-access';
import { BINARY_SNIFF_BYTES } from './files/text-encoding';

const GIT_TIMEOUT_MS = 5000;

type GitFailure = 'over-limit' | 'answered' | 'busy';

// A repository's own config can name commands to run. These only read commits, so nothing here
// touches the working tree or its clean filters, and neither read asks for a textconv. A partial
// clone would fetch a missing object from whatever its config names, so that's off too.
const runGit = async (
  folder: string,
  args: string[],
): Promise<{ stdout: Uint8Array } | { failed: GitFailure }> => {
  const result = await captureBytes(gitCommand(['--literal-pathspecs', ...args]), {
    cwd: folder,
    env: { ...gitEnvironment(), GIT_NO_LAZY_FETCH: '1' },
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: MAX_FILE_BYTES,
  }).catch(() => undefined);

  if (result?.ok) return { stdout: result.stdout };

  if (result?.overLimit) return { failed: 'over-limit' };

  // Git said no, as it does outside a repository or for a file HEAD doesn't have, rather than failing.
  return { failed: result?.signal === null ? 'answered' : 'busy' };
};

const gitBusy = () => new WorkflowControlError('unavailable', 'Git could not answer in time.');

const OVER_LIMIT = `This file was over ${MAX_FILE_SIZE} in HEAD, so it is not compared.`;

// From `./` since a folder can be part of a repository, and past the colon it's only ever a path.
const inHead = (path: string) => `HEAD:./${path}`;

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/** The file as HEAD has it, for the editor to compare with. */
export const readHeadText = async (folder: string, path: string): Promise<CodeHead> => {
  await (await openCodeFile(folder, path)).close();

  const read = await runGit(folder, ['cat-file', 'blob', inHead(path)]);

  if ('failed' in read) {
    if (read.failed === 'over-limit') return { unavailable: OVER_LIMIT };

    if (read.failed === 'answered') return { unavailable: 'This file is not in HEAD.' };

    throw gitBusy();
  }

  if (read.stdout.subarray(0, BINARY_SNIFF_BYTES).includes(0))
    return { unavailable: 'This file was binary in HEAD, so it is not compared.' };

  return { text: decode(read.stdout) };
};

const COMMIT = /^([a-f0-9]{40,64}) /;

// Git's porcelain format: the commit, a line for each field, then the line itself after a tab.
const parseBlame = (output: string): CodeBlame => {
  const [first = '', ...rest] = output.split('\n');

  const field = (name: string) =>
    rest.find((line) => line.startsWith(`${name} `))?.slice(name.length + 1);

  const commit = COMMIT.exec(first)?.[1];
  const seconds = Number(field('author-time'));

  if (!commit || !Number.isFinite(seconds))
    throw new WorkflowControlError('unavailable', 'Git returned an unexpected blame.');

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
      return new WorkflowControlError('invalid-request', OVER_LIMIT);
    case 'answered':
      return new WorkflowControlError('invalid-request', `HEAD has no line ${line} of this file.`);
    case 'busy':
      return gitBusy();
  }
};

/** Who last changed a line of the file as HEAD has it, counting from one. */
export const blameHeadLine = async (
  folder: string,
  path: string,
  line: number,
): Promise<CodeBlame> => {
  await (await openCodeFile(folder, path)).close();

  const size = await runGit(folder, ['cat-file', '-s', inHead(path)]);

  if ('failed' in size) throw blameFailure(size.failed, line);

  if (Number(decode(size.stdout)) > MAX_FILE_BYTES)
    throw new WorkflowControlError('invalid-request', OVER_LIMIT);

  const blame = await runGit(folder, [
    'blame',
    '--porcelain',
    '--no-textconv',
    `-L${line},${line}`,
    'HEAD',
    '--',
    path,
  ]);

  if ('failed' in blame) throw blameFailure(blame.failed, line);

  return parseBlame(decode(blame.stdout));
};

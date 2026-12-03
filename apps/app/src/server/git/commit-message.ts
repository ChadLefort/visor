import { getLogger } from '@logtape/logtape';
import { MAX_COMMIT_MESSAGE_LENGTH } from '@visor/shared/git/git';
import type { GitCommitMessage, GitCommitMessageRequest } from '@visor/shared/git/git';
import { WorkflowControlError } from '@visor/shared/responses';

import { PATCH } from './diffs';
import { READ_TIMEOUT_MS, readFilterOverrides } from './run';
import type { Git } from './run';
import { readStatus } from './status';

const logger = getLogger(['visor', 'git', 'commit-message']);

const MAX_DIFF_CHARS = 24_000;
const RECENT_COMMITS = 5;

export const COMMIT_MESSAGE_SYSTEM_PROMPT = [
  'Write a clear Git commit message for the staged changes.',
  'Match the style of the recent commits when given; otherwise write a concise imperative subject line of at most 72 characters.',
  'Add a blank line and a brief body only when the diff has non-obvious context or multiple distinct parts.',
  'Return only the commit message text with no markdown code fences, surrounding quotes, or commentary.',
].join('\n');

export type CommitMessageComplete = (input: {
  systemPrompt: string;
  prompt: string;
  model?: { provider: string; modelId: string };
  signal?: AbortSignal;
}) => Promise<string>;

const truncateDiff = (diff: string, limit: number) => {
  if (diff.length <= limit) return { diff, truncated: false };

  const cut = diff.lastIndexOf('\n', limit);
  const end = cut > limit * 0.6 ? cut : limit;

  return { diff: diff.slice(0, end), truncated: true };
};

const readRecentSubjects = async (git: Git) => {
  const result = await git.run(['log', '-n', String(RECENT_COMMITS), '--format=%s'], {
    timeout: READ_TIMEOUT_MS,
  });

  if (!result.ok) return [];

  return result.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
};

const readPerFilePatches = async (
  git: Git,
  overrides: readonly string[],
  paths: readonly string[],
) => {
  let remaining = MAX_DIFF_CHARS;
  const parts: string[] = [];

  for (const path of paths) {
    if (remaining <= 0) break;

    const result = await git.run([...overrides, 'diff', ...PATCH, '--cached', '--', path], {
      timeout: READ_TIMEOUT_MS,
    });

    if (!result.ok || !result.stdout) continue;

    const piece = truncateDiff(result.stdout, remaining).diff;

    if (piece) {
      parts.push(piece);
      remaining -= piece.length + 1;
    }
  }

  return parts.join('\n');
};

const readStagedPatch = async (
  git: Git,
  overrides: readonly string[],
  paths: readonly string[],
) => {
  const result = await git.run([...overrides, 'diff', ...PATCH, '--cached'], {
    timeout: READ_TIMEOUT_MS,
  });

  if (result.ok) return truncateDiff(result.stdout, MAX_DIFF_CHARS);

  if (result.overLimit) {
    return { diff: await readPerFilePatches(git, overrides, paths), truncated: true };
  }

  throw new WorkflowControlError('unavailable', 'Git could not read the staged diff.');
};

const buildPrompt = ({
  branch,
  recent,
  stat,
  diff,
  truncated,
}: {
  branch: string | null;
  recent: string[];
  stat: string;
  diff: string;
  truncated: boolean;
}) => {
  const sections: string[] = [];

  if (branch) sections.push(`Branch: ${branch}`);

  if (recent.length) {
    sections.push(`Recent commit subjects:\n${recent.map((line) => `- ${line}`).join('\n')}`);
  }

  if (stat) sections.push(`Staged summary:\n${stat}`);

  if (diff) {
    sections.push(`Staged diff${truncated ? ' (truncated to fit size limit)' : ''}:\n${diff}`);
  }

  return sections.join('\n\n');
};

const stripCodeFence = (text: string) => {
  const fenced = /^```[^\n]*\n([\s\S]*?)\n```$/.exec(text);

  return fenced ? fenced[1].trim() : text;
};

const stripOuterQuotes = (text: string) => {
  if (text.length < 2) return text;

  const first = text[0];

  if ((first === '"' || first === "'") && text.at(-1) === first) return text.slice(1, -1).trim();

  return text;
};

export const cleanCommitMessage = (raw: string) => {
  const normalized = raw.replaceAll(/\r\n?/g, '\n').trim();
  const unwrapped = stripOuterQuotes(stripCodeFence(normalized)).trim();

  return unwrapped.slice(0, MAX_COMMIT_MESSAGE_LENGTH).trim();
};

export const generateCommitMessage = async (
  git: Git,
  complete: CommitMessageComplete,
  request: GitCommitMessageRequest = {},
  signal?: AbortSignal,
): Promise<GitCommitMessage> => {
  signal?.throwIfAborted();

  const status = await readStatus(git, []);

  if (!status.staged.length) {
    throw new WorkflowControlError(
      'invalid-request',
      'Stage at least one change before generating a commit message.',
    );
  }

  const overrides = await readFilterOverrides(git);
  const paths = status.staged.map(({ path }) => path);

  const [recent, statResult, patch] = await Promise.all([
    readRecentSubjects(git),
    git.run([...overrides, 'diff', '--cached', '--stat', '--summary', '--no-color'], {
      timeout: READ_TIMEOUT_MS,
    }),
    readStagedPatch(git, overrides, paths),
  ]);

  signal?.throwIfAborted();

  const model =
    request.provider && request.modelId
      ? { provider: request.provider, modelId: request.modelId }
      : undefined;

  const prompt = buildPrompt({
    branch: status.branch,
    recent,
    stat: statResult.ok ? statResult.stdout.trim() : '',
    diff: patch.diff,
    truncated: patch.truncated,
  });

  const raw = await complete({
    systemPrompt: COMMIT_MESSAGE_SYSTEM_PROMPT,
    prompt,
    ...(model ? { model } : {}),
    signal,
  });

  const message = cleanCommitMessage(raw);

  if (!message) {
    throw new WorkflowControlError('unavailable', 'The model returned an empty commit message.');
  }

  logger.debug('Generated commit message (truncated: {truncated})', {
    truncated: patch.truncated,
  });

  return { message, truncated: patch.truncated };
};

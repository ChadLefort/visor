import { basename, dirname, join } from 'node:path';

import { bunExecutable } from '@visor/shared/build/bun-executable.node';
import type { CodeLintProblem } from '@visor/shared/code/code';
import { LRUCache } from 'lru-cache';
import * as z from 'zod/mini';

import { capture } from '~/server/processes/capture';
import { safeEnvironment } from '~/server/processes/environment';

const LINT_TIMEOUT_MS = 5000;

// Each pause in typing lints, and only asking whether a project has settings costs as much as that.
const SETTINGS_MS = 60_000;
const MAX_SETTINGS = 256;

const LINTED = /\.[cm]?[jt]sx?$/;

type Run = { cwd: string; input?: string; timeout: number };

// With only what it needs from the environment, since a project's `eslint.config.js` is code. Its
// `lint` script would take over from the real thing without the lifecycle set.
const runLint = async (args: string[], { cwd, input, timeout }: Run) => {
  const { code, stdout } = await capture(
    [bunExecutable(), '--no-env-file', '--no-script', 'lint', ...args],
    {
      cwd,
      env: { ...safeEnvironment(), npm_lifecycle_event: 'lint' },
      input,
      stderr: 'ignore',
      timeout,
    },
  );

  // One means it found problems. Two is that it couldn't look, like a config it can't read.
  return code === 0 || code === 1 ? stdout : undefined;
};

const settings = new LRUCache<string, Promise<boolean>>({ max: MAX_SETTINGS, ttl: SETTINGS_MS });

const hasSettings = (cwd: string, timeout: number) => {
  const known = settings.get(cwd);

  if (known) return known;

  const found = runLint(['--doctor'], { cwd, timeout }).then(
    (output) => output?.startsWith('Using ') ?? false,
  );

  settings.set(cwd, found);

  return found;
};

const MessageSchema = z.record(z.string(), z.unknown());

type Message = z.output<typeof MessageSchema>;

const LintOutputSchema = z.object({
  results: z.array(z.object({ messages: z.array(MessageSchema) })),
});

const place = (line: unknown, column: unknown) =>
  typeof line === 'number' && typeof column === 'number'
    ? { line: line - 1, character: column - 1 }
    : undefined;

// Only what a rule found: without one it's about the file, like being ignored.
const toProblem = ({ ruleId, severity, message, line, column, endLine, endColumn }: Message) => {
  const start = place(line, column);

  if (typeof ruleId !== 'string' || typeof message !== 'string' || !start) return [];

  const problem: CodeLintProblem = {
    range: { start, end: place(endLine, endColumn) ?? start },
    severity: severity === 2 ? 1 : 2,
    code: ruleId,
    message,
  };

  return [problem];
};

// `json-with-metadata` has the same shape, in characters, whichever config it found. Plain `json`
// switches to oxlint's own, counted in bytes, for a project with `.oxlintrc.json`.
const messagesIn = (output: string) => {
  const parsed = z.parse(LintOutputSchema, JSON.parse(output));

  return parsed.results.flatMap(({ messages }) => messages);
};

/**
 * What the project's lint settings say about this text, for a saved file or not. Empty for a project
 * with none, since Bun's defaults could mark every line of it, and when it couldn't look. Nothing at
 * all for code that doesn't parse yet, which says nothing about what was marked before.
 */
export const lintCodeText = async (
  directory: string,
  path: string,
  text: string,
  timeout = LINT_TIMEOUT_MS,
): Promise<CodeLintProblem[] | null> => {
  if (!LINTED.test(path)) return [];

  try {
    const cwd = dirname(join(directory, path));

    if (!(await hasSettings(cwd, timeout))) return [];

    const output = await runLint(
      [
        '--format=json-with-metadata',
        '--no-warn-ignored',
        '--stdin',
        `--stdin-filename=${basename(path)}`,
      ],
      { cwd, input: text, timeout },
    );

    if (output === undefined) return [];

    const messages = messagesIn(output);

    return messages.some(({ fatal }) => fatal) ? null : messages.flatMap(toProblem);
  } catch {
    return [];
  }
};

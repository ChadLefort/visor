import * as z from 'zod/mini';

import { formatBytes } from '../bytes';

export const SHELL_READ_TIMEOUT_MS = 15_000;
export const SHELL_READ_MAX_BYTES = 1024 * 1024;

export const SHELL_PROBLEMS = ['timed out', 'too large', 'failed', 'unusable'] as const;

export type ShellProblem = (typeof SHELL_PROBLEMS)[number];

const SHELL_PROBLEM_TEXT: Record<ShellProblem, string> = {
  'timed out': `it took longer than ${SHELL_READ_TIMEOUT_MS / 1000} seconds`,
  'too large': `it printed more than ${formatBytes(SHELL_READ_MAX_BYTES)}`,
  failed: 'it exited with an error',
  unusable: "its environment had no PATH or another HOME, or wasn't readable",
};

export const describeShellProblem = (problem: ShellProblem) => SHELL_PROBLEM_TEXT[problem];

export const BackgroundStatusSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
});

export type BackgroundStatus = z.infer<typeof BackgroundStatusSchema>;

export const BackgroundInputSchema = z.object({ enabled: z.boolean() });

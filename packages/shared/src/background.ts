import * as z from 'zod/mini';

// Names only, never values, and a bounded few of them, so a launch's report fits a control message.
const VariableNames = z
  .array(z.string().check(z.regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)))
  .check(z.maxLength(24));

export const EnvironmentChangesSchema = z.object({
  added: VariableNames,
  removed: VariableNames,
  changed: VariableNames,
});

export type EnvironmentChanges = z.infer<typeof EnvironmentChangesSchema>;

export const describeEnvironmentChanges = ({ added, changed, removed }: EnvironmentChanges) =>
  [
    added.length ? `added ${added.join(', ')}` : '',
    changed.length ? `changed ${changed.join(', ')}` : '',
    removed.length ? `removed ${removed.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');

export const SHELL_PROBLEMS = ['timed out', 'too large', 'failed', 'unusable'] as const;

export type ShellProblem = (typeof SHELL_PROBLEMS)[number];

const SHELL_PROBLEM_TEXT: Record<ShellProblem, string> = {
  'timed out': 'it took longer than 15 seconds',
  'too large': 'it printed more than 1 MB',
  failed: 'it exited with an error',
  unusable: "its environment had no PATH or another HOME, or wasn't readable",
};

export const describeShellProblem = (problem: ShellProblem) => SHELL_PROBLEM_TEXT[problem];

export const EnvironmentNoticeSchema = z.object({
  changes: z.optional(EnvironmentChangesSchema),
  unread: z.optional(z.enum(SHELL_PROBLEMS)),
});

export type EnvironmentNotice = z.infer<typeof EnvironmentNoticeSchema>;

export const BackgroundStatusSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  environment: z.optional(EnvironmentNoticeSchema),
  /** Whether the Mac app starts its backend from the last launch's environment; only it can. */
  keepEnvironment: z.optional(z.boolean()),
});

export type BackgroundStatus = z.infer<typeof BackgroundStatusSchema>;

export const BackgroundInputSchema = z.object({ enabled: z.boolean() });

export const KeepEnvironmentInputSchema = z.object({ keep: z.boolean() });

import * as z from 'zod/mini';

// Names only, never values, and a bounded few of them, so a launch's report fits a control message.
const VariableNames = z
  .array(z.string().check(z.regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/)))
  .check(z.maxLength(24));

/** The login shell's variables that differ from the ones this backend started with, by name. */
export const EnvironmentChangesSchema = z.object({
  added: VariableNames,
  removed: VariableNames,
  changed: VariableNames,
});

export type EnvironmentChanges = z.infer<typeof EnvironmentChangesSchema>;

/** As the log and Settings say it: "added A; changed B, C; removed D". */
export const describeEnvironmentChanges = ({ added, changed, removed }: EnvironmentChanges) =>
  [
    added.length ? `added ${added.join(', ')}` : '',
    changed.length ? `changed ${changed.join(', ')}` : '',
    removed.length ? `removed ${removed.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join('; ');

/** Why the login shell couldn't be read, as Settings says it: never what it held. */
export const SHELL_PROBLEMS = ['timed out', 'too large', 'failed', 'unusable'] as const;

export type ShellProblem = (typeof SHELL_PROBLEMS)[number];

const SHELL_PROBLEM_TEXT: Record<ShellProblem, string> = {
  'timed out': 'it took longer than 15 seconds',
  'too large': 'it printed more than 1 MB',
  failed: 'it exited with an error',
  unusable: "its environment had no PATH or another HOME, or wasn't readable",
};

/** Why the login shell couldn't be read, as the log and Settings say it. */
export const describeShellProblem = (problem: ShellProblem) => SHELL_PROBLEM_TEXT[problem];

/**
 * What the app noticed about the login shell since this backend started from an earlier read of
 * it: what changed, or that the shell couldn't be read at all.
 */
export const EnvironmentNoticeSchema = z.object({
  changes: z.optional(EnvironmentChangesSchema),
  unread: z.optional(z.enum(SHELL_PROBLEMS)),
});

export type EnvironmentNotice = z.infer<typeof EnvironmentNoticeSchema>;

/**
 * Whether this Mac's backend can start at login, which only the Mac app's backend can, and does,
 * and what the app noticed about the login shell since this backend started.
 */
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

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

/**
 * Whether this Mac's backend can start at login, which only the Mac app's backend can, and does,
 * and how the login shell has changed since this backend started, when the app noticed.
 */
export const BackgroundStatusSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  environment: z.optional(EnvironmentChangesSchema),
});

export type BackgroundStatus = z.infer<typeof BackgroundStatusSchema>;

export const BackgroundInputSchema = z.object({ enabled: z.boolean() });

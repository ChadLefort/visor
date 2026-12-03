import * as z from 'zod/mini';

const PlaceSchema = z.int().check(z.gte(1));

export const SettingsFileSchema = z.object({
  path: z.string(),
  problem: z.optional(
    z.object({
      message: z.string(),
      line: z.optional(PlaceSchema),
      column: z.optional(PlaceSchema),
    }),
  ),
});

export type SettingsFile = z.infer<typeof SettingsFileSchema>;

export const settingsFileProblem = ({ path, problem }: SettingsFile) =>
  problem &&
  `${path}${problem.line ? ` line ${problem.line}, column ${problem.column ?? 1}` : ''}: ${problem.message}`;

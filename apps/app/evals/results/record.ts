import { join } from 'node:path';

import * as z from 'zod/mini';

import { runFolders } from '../isolation/folders';

const UsageSchema = z.object({
  input: z.number(),
  output: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
});

const CallSchema = z.object({
  name: z.string(),
  args: z.record(z.string(), z.unknown()),
  via: z.enum(['model', 'script']),
  error: z.optional(z.string()),
});

const ChatResultSchema = z.object({
  name: z.string(),
  rep: z.number(),
  codemode: z.boolean(),
  script: z.optional(z.enum(['better', 'worse', 'either'])),
  problems: z.array(z.string()),
  calls: z.array(CallSchema),
  scripts: z.number(),
  replies: z.number(),
  usage: UsageSchema,
  cost: z.number(),
  models: z.array(z.string()),
  seconds: z.number(),
});

export type ChatResult = z.infer<typeof ChatResultSchema>;

const RunSchema = z.object({
  label: z.string(),
  model: z.string(),
  commit: z.string(),
  startedAt: z.string(),
  stopped: z.optional(z.string()),
  chats: z.array(ChatResultSchema),
});

export type Run = z.infer<typeof RunSchema>;

const resultsFile = (label: string) => join(runFolders(label).results, 'results.json');

export const saveRun = (run: Run) =>
  Bun.write(resultsFile(run.label), JSON.stringify(run, null, 1));

export const loadRun = async (label: string) => {
  const file = Bun.file(resultsFile(label));

  if (!(await file.exists())) throw new Error(`There is no saved run called ${label}.`);

  return RunSchema.parse(await file.json());
};

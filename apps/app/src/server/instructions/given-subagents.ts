import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { SubagentCheckSchema } from '@visor/shared/agents/subagent-files';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import * as z from 'zod/mini';

import { DEFINITION_COUNT_LIMIT } from '~/server/workflow/definition-catalog';

import { entriesOf } from './definition-files';
import type { SubagentFileActions } from './subagent-files';

export const GivenSubagentsSchema = z.object({
  files: z.array(SubagentCheckSchema).check(z.maxLength(DEFINITION_COUNT_LIMIT)),
});

export type GivenSubagents = z.infer<typeof GivenSubagentsSchema>;

export const subagentsToGive = async ({
  list,
}: Pick<SubagentFileActions, 'list'>): Promise<GivenSubagents> => ({
  files: (await list()).files
    .filter(({ error, replaced }) => !error && !replaced)
    .slice(0, DEFINITION_COUNT_LIMIT)
    .map(({ name, text }) => ({ name, text })),
});

export const keepGivenSubagents = async (directory: string, { files }: GivenSubagents) => {
  await mkdir(directory, { recursive: true });

  const given = new Map(files.map(({ name, text }) => [`${name}.md`, text]));

  for (const entry of await entriesOf(directory)) {
    if (entry.endsWith('.md') && !given.has(entry)) {
      await rm(join(directory, entry), { recursive: true, force: true });
    }
  }

  for (const [entry, text] of given) {
    const path = join(directory, entry);

    if ((await readFile(path, 'utf8').catch(() => undefined)) !== text) {
      await writeFileAtomic(path, text);
    }
  }
};

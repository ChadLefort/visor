import { mkdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { SubagentCheckSchema } from '@visor/shared/agents/subagent-files';
import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import * as z from 'zod/mini';

import { DEFINITION_COUNT_LIMIT } from '~/server/workflow/definition-catalog';

import { entriesOf } from './definition-files';

export const GivenDefinitionsSchema = z.object({
  files: z.array(SubagentCheckSchema).check(z.maxLength(DEFINITION_COUNT_LIMIT)),
});

export type GivenDefinitions = z.infer<typeof GivenDefinitionsSchema>;

type OwnerFile = { name: string; text: string; error?: string; replaced?: true };

type OwnerFiles = { list: () => Promise<{ files: readonly OwnerFile[] }> };

export const definitionsToGive = async ({ list }: OwnerFiles): Promise<GivenDefinitions> => ({
  files: (await list()).files
    .filter(({ error, replaced }) => !error && !replaced)
    .slice(0, DEFINITION_COUNT_LIMIT)
    .map(({ name, text }) => ({ name, text })),
});

export const keepGivenDefinitions = async (directory: string, { files }: GivenDefinitions) => {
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

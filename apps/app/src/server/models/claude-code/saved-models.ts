import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { piAgentDir } from '~/server/runtime/home';

import { CatalogEntrySchema, MODELS_STORE, MODELS_STORE_BYTES } from '../discovery-storage';
import { readPiJson } from '../settings/global-settings-file';

export const CLAUDE_CODE = 'claude-code';

export const ClaudeModelsSchema = z.pick(CatalogEntrySchema, { models: true });

type ClaudeModels = z.infer<typeof ClaudeModelsSchema>;

export const saveClaudeModels = async ({ models }: ClaudeModels, agentDir = piAgentDir()) => {
  const path = join(agentDir, MODELS_STORE);
  const saved = z.parse(JsonObjectSchema, readPiJson(path, MODELS_STORE_BYTES) ?? {});
  const held = ClaudeModelsSchema.safeParse(saved[CLAUDE_CODE]);

  if (held.success && Bun.deepEquals(held.data.models, models)) return false;

  await mkdir(agentDir, { recursive: true });
  await writeFileAtomic(path, JSON.stringify({ ...saved, [CLAUDE_CODE]: { models } }));

  return true;
};

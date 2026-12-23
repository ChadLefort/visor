import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { VM_PROVIDER } from '@visor/shared/vms/vm-models';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { piAgentDir } from '~/server/runtime/home';

import { CatalogEntrySchema, MODELS_STORE, MODELS_STORE_BYTES } from './discovery-storage';
import { readPiJson } from './settings/global-settings-file';

export const GivenModelsSchema = z.pick(CatalogEntrySchema, { models: true });

type GivenModels = z.infer<typeof GivenModelsSchema>;

export const keepGivenModels = async ({ models }: GivenModels, agentDir = piAgentDir()) => {
  const path = join(agentDir, MODELS_STORE);
  const saved = z.parse(JsonObjectSchema, readPiJson(path, MODELS_STORE_BYTES) ?? {});
  const held = GivenModelsSchema.safeParse(saved[VM_PROVIDER]);

  if (held.success && Bun.deepEquals(held.data.models, models)) return false;

  await mkdir(agentDir, { recursive: true });
  await writeFileAtomic(path, JSON.stringify({ ...saved, [VM_PROVIDER]: { models } }));

  return true;
};

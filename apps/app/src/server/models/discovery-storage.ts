import { statSync } from 'node:fs';
import { join } from 'node:path';

import type { Credential, CredentialStore, ModelsStore } from '@earendil-works/pi-ai';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { JsonObjectSchema, parseOrThrow } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { readPiJson } from './settings/global-settings-file';

const atMost = (max: number) =>
  z.refine<Record<string, unknown>>((value) => Object.keys(value).length <= max);

const CredentialsSchema = z
  .record(
    z.string(),
    z.union([
      z.looseObject({
        type: z.literal('oauth'),
        access: z.string(),
        refresh: z.string(),
        expires: z.number(),
      }),
      z.looseObject({
        type: z.literal('api_key'),
        key: z.optional(z.string()),
        env: z.optional(z.record(z.string(), z.string())),
      }),
    ]),
  )
  .check(atMost(256));

// Match Pi's non-command interpolation, but never resolve a stored !command here.
const discoveryKey = (key: string | undefined, env: Record<string, string> | undefined) => {
  if (!key || key.startsWith('!')) return key;

  let missing = false;

  const value = key.replaceAll(
    /\$(\$|!|\{[A-Za-z_][A-Za-z0-9_]*\}|[A-Za-z_][A-Za-z0-9_]*)/g,
    (_match, ref: string) => {
      if (ref === '$' || ref === '!') return ref;

      const name = ref.startsWith('{') ? ref.slice(1, -1) : ref;
      const entry = env?.[name] || process.env[name];

      if (!entry) missing = true;

      return entry ?? '';
    },
  );

  return missing ? undefined : value;
};

const denied = async (): Promise<never> => {
  throw new Error('Pi discovery cannot modify credentials or catalogs.');
};

// When auth.json last changed, so a sign-in made after the backend started counts.
const changedAt = (path: string) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    // An absent auth file has no revision and can be rediscovered after sign-in.

    return undefined;
  }
};

export const createDiscoveryCredentials = (agentDir = getAgentDir()): CredentialStore => {
  const path = join(agentDir, 'auth.json');
  let snapshot: { entries: Record<string, Credential>; changed?: number } | undefined;

  const load = () => {
    const changed = changedAt(path);

    if (snapshot && snapshot.changed === changed) return snapshot.entries;

    const data = parseOrThrow(
      CredentialsSchema,
      readPiJson(path) ?? {},
      () => new Error('Pi credentials are unavailable.'),
    );

    const entries = Object.create(null) as Record<string, Credential>;

    for (const [provider, entry] of Object.entries(data)) entries[provider] = entry;

    snapshot = { entries, changed };

    return entries;
  };

  return {
    read: async (provider, options) => {
      options?.signal?.throwIfAborted();

      const entry = load()[provider];

      if (!entry) return undefined;

      const copy = structuredClone(entry);

      return copy.type === 'api_key' ? { ...copy, key: discoveryKey(copy.key, copy.env) } : copy;
    },
    list: async (options) => {
      options?.signal?.throwIfAborted();

      return Object.entries(load()).map(([providerId, entry]) => ({
        providerId,
        type: entry.type,
      }));
    },
    modify: denied,
    delete: denied,
  };
};

const MODALITIES = z.array(z.enum(['text', 'image']));
const POSITIVE = z.number().check(z.positive());

const BASE_MODEL = {
  id: z.string(),
  name: z.string(),
  api: z.string(),
  provider: z.string(),
  baseUrl: z.string(),
  input: MODALITIES,
  cost: z.looseObject({
    input: z.number(),
    output: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
  }),
};

const CachedModelSchema = z.union([
  z.looseObject({
    ...BASE_MODEL,
    type: z.literal('image'),
    output: MODALITIES.check(z.refine((output) => output.includes('image'))),
  }),
  z.looseObject({ ...BASE_MODEL, type: z.literal('classifier'), contextWindow: POSITIVE }),
  z.looseObject({
    ...BASE_MODEL,
    type: z.optional(z.literal('chat')),
    reasoning: z.boolean(),
    contextWindow: POSITIVE,
    maxTokens: POSITIVE,
  }),
]);

const CatalogEntrySchema = z.object({
  models: z.array(CachedModelSchema).check(z.maxLength(16_384)),
  lastModified: z.optional(z.number()),
  checkedAt: z.optional(z.number()),
  etag: z.optional(z.string()),
});

const catalogUnavailable = () => new Error('Pi catalog cache is unavailable.');

export const createDiscoveryModelsStore = (agentDir = getAgentDir()): ModelsStore => {
  const data = parseOrThrow(
    JsonObjectSchema.check(atMost(256)),
    readPiJson(join(agentDir, 'models-store.json'), 8_388_608) ?? {},
    catalogUnavailable,
  );

  return {
    read: async (provider, options) => {
      options?.signal?.throwIfAborted();

      const found = data[provider];

      if (found === undefined) return undefined;

      const entry = parseOrThrow(CatalogEntrySchema, found, catalogUnavailable);

      return {
        models: structuredClone(entry.models),
        lastModified: entry.lastModified,
        checkedAt: entry.checkedAt,
        etag: entry.etag,
      };
    },
    write: denied,
    delete: denied,
  };
};

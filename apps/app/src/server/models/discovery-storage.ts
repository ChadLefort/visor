import { statSync } from 'node:fs';
import { join } from 'node:path';

import type { AnyModel, Credential, CredentialStore, ModelsStore } from '@earendil-works/pi-ai';
import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { isRecord } from '@visor/shared/json-shape';

import { readPiJson } from './settings/global-settings-file';

const stringRecord = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every((entry) => typeof entry === 'string');

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const credential = (value: unknown): value is Credential => {
  if (!isRecord(value)) return false;

  if (value.type === 'oauth') {
    return (
      typeof value.access === 'string' && typeof value.refresh === 'string' && finite(value.expires)
    );
  }

  return (
    value.type === 'api_key' &&
    (value.key === undefined || typeof value.key === 'string') &&
    (value.env === undefined || stringRecord(value.env))
  );
};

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

    const data = readPiJson(path) ?? {};

    if (!isRecord(data) || Object.keys(data).length > 256) {
      throw new Error('Pi credentials are unavailable.');
    }

    const entries = Object.create(null) as Record<string, Credential>;

    for (const [provider, entry] of Object.entries(data)) {
      if (!credential(entry)) throw new Error('Pi credentials are unavailable.');

      entries[provider] = entry;
    }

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

const cachedModel = (value: unknown): value is AnyModel => {
  if (
    !isRecord(value) ||
    !['id', 'name', 'api', 'provider', 'baseUrl'].every((key) => typeof value[key] === 'string')
  ) {
    return false;
  }

  if (
    !Array.isArray(value.input) ||
    !value.input.every((entry) => entry === 'text' || entry === 'image')
  ) {
    return false;
  }

  if (
    !isRecord(value.cost) ||
    !['input', 'output', 'cacheRead', 'cacheWrite'].every(
      (key) => isRecord(value.cost) && finite(value.cost[key]),
    )
  ) {
    return false;
  }

  if (value.type === 'image') {
    return (
      Array.isArray(value.output) &&
      value.output.includes('image') &&
      value.output.every((entry) => entry === 'text' || entry === 'image')
    );
  }

  if (value.type === 'classifier') return finite(value.contextWindow) && value.contextWindow > 0;

  return (
    (value.type === undefined || value.type === 'chat') &&
    typeof value.reasoning === 'boolean' &&
    finite(value.contextWindow) &&
    value.contextWindow > 0 &&
    finite(value.maxTokens) &&
    value.maxTokens > 0
  );
};

export const createDiscoveryModelsStore = (agentDir = getAgentDir()): ModelsStore => {
  const data = readPiJson(join(agentDir, 'models-store.json'), 8_388_608) ?? {};

  if (!isRecord(data) || Object.keys(data).length > 256) {
    throw new Error('Pi catalog cache is unavailable.');
  }

  return {
    read: async (provider, options) => {
      options?.signal?.throwIfAborted();

      const entry = data[provider];

      if (entry === undefined) return undefined;

      if (
        !isRecord(entry) ||
        !Array.isArray(entry.models) ||
        entry.models.length > 16_384 ||
        !entry.models.every(cachedModel) ||
        (entry.lastModified !== undefined && !finite(entry.lastModified)) ||
        (entry.checkedAt !== undefined && !finite(entry.checkedAt)) ||
        (entry.etag !== undefined && typeof entry.etag !== 'string')
      ) {
        throw new Error('Pi catalog cache is unavailable.');
      }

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

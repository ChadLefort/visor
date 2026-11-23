import type { ManagedService } from '@visor/shared/managed-services';

import { createPromiseCache, within } from '@/server/cache/promises';

import type { ServiceKinds } from './list';

// A repository's services change with its visor config, rarely; a look never waits long on visor.
const KEPT_MS = 10 * 60_000;
const WAIT_MS = 2_000;
const CATALOGUE_TIMEOUT_MS = 60_000;

type Service = Pick<ManagedService, 'id' | 'kind'>;

type Catalogue = (sourceRepo: string, signal: AbortSignal) => Promise<Service[]>;

/**
 * Each managed service's kind across the repositories given, from visor's catalogue of each. An id
 * two catalogues disagree on has no kind, and a catalogue that fails or is slow adds nothing.
 */
export const createServiceKinds = (catalogue: Catalogue) => {
  const kept = createPromiseCache<string, Service[]>({
    ttlMs: KEPT_MS,
    maxEntries: 100,
    cacheErrors: true,
  });

  const servicesOf = (repo: string) =>
    within(
      kept
        .read(repo, () => catalogue(repo, AbortSignal.timeout(CATALOGUE_TIMEOUT_MS)))
        .catch((): Service[] => []),
      WAIT_MS,
      [],
    );

  return async (repos: Iterable<string>): Promise<ServiceKinds> => {
    const kinds = new Map<string, ManagedService['kind'] | null>();

    for (const { id, kind } of (await Promise.all([...new Set(repos)].map(servicesOf))).flat())
      kinds.set(id, kinds.has(id) && kinds.get(id) !== kind ? null : kind);

    return new Map([...kinds].flatMap(([id, kind]) => (kind ? [[id, kind] as const] : [])));
  };
};

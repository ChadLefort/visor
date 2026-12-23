import { defineDoc } from '@earendil-works/pi-durable';
import type * as z from 'zod/mini';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { isPlace } from './places';
import type { GivenPlacesSchema, Place } from './places';

const GivenPlacesDoc = defineDoc<{ places: Place[] }>({
  kind: 'durable.given-places',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ places: [] }),
});

export const createGivenPlaces = (
  { harness, root, context }: FeatureContext,
  changed: () => void,
) => {
  const names = new Map<string, string>();
  let given: readonly Place[] = [];

  const use = (places: readonly Place[]) => {
    given = places;

    for (const { url, name } of places) names.set(url, name);

    changed();
  };

  return {
    list: () => given,
    find: (url: string): Place | undefined =>
      isPlace(url) ? { url, name: names.get(url) ?? 'Another instance' } : undefined,
    load: async () => {
      const kept = await harness().snapshot(GivenPlacesDoc, root().id, context);

      if (kept) use(kept.places);
    },
    keep: async ({ places }: z.infer<typeof GivenPlacesSchema>) => {
      use(places);
      await root().commit(async (tx) => {
        (await tx.doc(GivenPlacesDoc, root().id)).places = places;
      }, context);
    },
  };
};

export type GivenPlaces = ReturnType<typeof createGivenPlaces>;

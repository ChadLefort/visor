import { QUERY_ROOTS } from '@visor/shared/streams/stream-notices';

// Its own module, so the pairing prompt every page has doesn't load the rest of linking's hooks.
export const LINK_KEY = QUERY_ROOTS.link;

export const BACKENDS_KEY = [...LINK_KEY, 'backends'] as const;

import * as z from 'zod';

import type { SecretRow } from '@/server/database/secret-rows';

/** A connector's saved record, or `empty` when nothing is saved. A malformed record throws. */
export const readConnectorSecret = async <S extends z.ZodType, E>(
  row: SecretRow,
  schema: S,
  empty: E,
): Promise<z.output<S> | E> => {
  const stored = await row.read();

  return stored === undefined ? empty : schema.parse(stored);
};

/**
 * A connector's saved record, read as `readConnectorSecret` reads it and written whole. Each read
 * of nothing saved gets a fresh `empty()`.
 */
export const connectorStore = <S extends z.ZodType, E>(
  row: SecretRow,
  schema: S,
  empty: () => E,
) => ({
  read: () => readConnectorSecret(row, schema, empty()),
  write: (value: z.output<S> | E) => row.write(value),
});

// Saved secrets only carry over to the exact saved origin, so a new server must be given them.
export const secretsAtOrigin = <T extends { url?: string }>(
  current: T,
  origin: string,
): Partial<T> => (origin === current.url ? current : {});

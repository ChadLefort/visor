import { eq } from 'drizzle-orm';

import type { OwnedStore } from './owned-store';
import { secrets } from './schema';

/** One JSON value in the profile's secrets table, read and written whole. */
export type SecretRow = { read: () => Promise<unknown>; write: (value: unknown) => Promise<void> };

export type SecretRows = (name: string) => SecretRow;

export const createSecretRows =
  ({ db, access }: Pick<OwnedStore, 'db' | 'access'>): SecretRows =>
  (name) => ({
    read: () =>
      access.run(() => {
        const value = db.select().from(secrets).where(eq(secrets.name, name)).get()?.value;

        return value ? (JSON.parse(value) as unknown) : undefined;
      }),
    write: (value) =>
      access.run(() => {
        // Nothing to keep has no JSON to store, so the row goes.
        if (value === undefined) {
          db.delete(secrets).where(eq(secrets.name, name)).run();

          return;
        }

        const text = JSON.stringify(value);

        db.insert(secrets)
          .values({ name, value: text })
          .onConflictDoUpdate({ target: secrets.name, set: { value: text } })
          .run();
      }),
  });

/** Secrets for tests and the demo, gone when the process ends. */
export const createMemorySecretRows = (initial: Record<string, unknown> = {}): SecretRows => {
  const values = structuredClone(initial);

  return (name) => ({
    read: async () => structuredClone(values[name]),
    write: async (value) => {
      values[name] = structuredClone(value);
    },
  });
};

import type * as z from 'zod';

import type { SecretRow } from '@/server/database/secret-rows';

import { readConnectorSecret, secretsAtOrigin } from './secrets';

type ConnectorUpdate<K extends string> =
  { remove: true } | ({ url: string } & Partial<Record<K, string | undefined>>);

/**
 * The saved record of a connector reached at an address with one secret, named `secret`, which
 * never reaches a page. Leaving the secret out of an update keeps the saved one at the same
 * address; a new address needs one again, and `remove` disconnects the connector.
 */
export const createConnectorConfig = <
  K extends string,
  C extends { url?: string | undefined } & Partial<Record<K, string | undefined>>,
>(
  schema: z.ZodType<C>,
  secret: K,
) => ({
  store: (row: SecretRow) => ({
    read: () => readConnectorSecret(row, schema, schema.parse({})),
    // An empty record has nothing to keep, so the row goes.
    write: (config: C) => row.write(config.url ? config : undefined),
  }),
  apply: (current: C, input: ConnectorUpdate<K>): C => {
    if ('remove' in input) return schema.parse({});

    const url = new URL(input.url).origin;
    const value = input[secret]?.trim() || secretsAtOrigin(current, url)[secret];

    return schema.parse({ url, ...(value ? { [secret]: value } : {}) });
  },
});

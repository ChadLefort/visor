import { ImmichUpdateSchema } from '@visor/shared/integrations/immich';
import { parseRequest } from '@visor/shared/responses';
import * as z from 'zod';

import { createConnectorConfig } from '@/server/connectors/config-store';

/** Where Immich is and the API key Visor reads albums with. The key never reaches a page. */
export type ImmichConfig = { url?: string; key?: string };

const storedText = z.string().min(1).optional();

const config = createConnectorConfig(z.object({ url: storedText, key: storedText }), 'key');

export const createImmichConfigStore = config.store;

export const parseImmichUpdate = (input: unknown) =>
  parseRequest(
    ImmichUpdateSchema,
    input,
    'Provide the Immich address and an API key from your Immich account settings.',
  );

export const applyImmichUpdate = config.apply;

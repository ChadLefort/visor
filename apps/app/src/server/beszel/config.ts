import { BeszelUpdateSchema } from '@visor/shared/integrations/beszel';
import { parseRequest } from '@visor/shared/responses';
import * as z from 'zod';

import { createConnectorConfig } from '@/server/connectors/config-store';

/** Beszel's hub and the API token Visor reads it with. The token never reaches a page. */
export type BeszelConfig = { url?: string; token?: string };

const storedText = z.string().min(1).optional();

const config = createConnectorConfig(z.object({ url: storedText, token: storedText }), 'token');

export const createBeszelConfigStore = config.store;

export const parseBeszelUpdate = (input: unknown) =>
  parseRequest(
    BeszelUpdateSchema,
    input,
    "Provide Beszel's address and an API token for a Beszel user.",
  );

export const applyBeszelUpdate = config.apply;

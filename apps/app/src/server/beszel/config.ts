import * as z from 'zod';

import { createConnectorConfig } from '~/server/connectors/config-store';

export type BeszelConfig = { url?: string; token?: string };

const storedText = z.string().min(1).optional();

const config = createConnectorConfig(z.object({ url: storedText, token: storedText }), 'token');

export const createBeszelConfigStore = config.store;

export const applyBeszelUpdate = config.apply;

import * as z from 'zod';

import { createConnectorConfig } from '~/server/connectors/config-store';

export type ImmichConfig = { url?: string; key?: string };

const storedText = z.string().min(1).optional();

const config = createConnectorConfig(z.object({ url: storedText, key: storedText }), 'key');

export const createImmichConfigStore = config.store;

export const applyImmichUpdate = config.apply;

import { BOT_CONNECTORS } from '@visor/shared/integrations/connector-words';
import { param, searchSchema } from '@visor/ui/search-params';
import * as z from 'zod/mini';

export const BOT_CONNECTOR_IDS = BOT_CONNECTORS.flatMap(({ connectors }) => [...connectors]);

export type BotConnector = (typeof BOT_CONNECTOR_IDS)[number];

export const ConnectorSearchSchema = searchSchema({ connector: param(z.enum(BOT_CONNECTOR_IDS)) });

import { API_PATHS } from '@visor/shared/api/api-paths';
import { withQuery } from '@visor/shared/api/route-path';
import { TicketSchema } from '@visor/shared/chats/ticket';
import * as z from 'zod/mini';

const ArchivedSchema = z.object({ items: z.array(TicketSchema) });

export const archivedAnswer = (query: Record<string, string>) => ({
  path: withQuery(API_PATHS.archived, query),
  schema: ArchivedSchema,
});

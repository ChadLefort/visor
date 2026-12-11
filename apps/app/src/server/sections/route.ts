import { Hono } from 'hono';

import { parsedBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { moveSectionRow, parseRowMove } from './sections';
import type { SectionContext } from './sections';

export const createSectionRoutes = (sections: SectionContext) =>
  new Hono<ApiEnv>().post('/sections/move', parsedBody(parseRowMove), async (c) =>
    c.json(await moveSectionRow(sections, c.req.valid('json'))),
  );

export type SectionsApp = ReturnType<typeof createSectionRoutes>;

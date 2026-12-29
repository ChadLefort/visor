import { MoveRowSchema } from '@visor/shared/sections/section-order';
import { Hono } from 'hono';

import { jsonBody } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';

import { moveSectionRow } from './sections';
import type { SectionContext } from './sections';

export const createSectionRoutes = (sections: SectionContext) =>
  new Hono<ApiEnv>().post(
    '/sections/move',
    jsonBody(MoveRowSchema, { message: 'Choose a chat or ticket and where it goes.' }),
    async (c) => c.json(await moveSectionRow(sections, c.req.valid('json'))),
  );

export type SectionsApp = ReturnType<typeof createSectionRoutes>;

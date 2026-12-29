import { JIRA_ATTACHMENT_ID, JIRA_ATTACHMENT_ROUTE } from '@visor/shared/jira/jira-attachments';
import type { JiraConnection } from '@visor/shared/jira/jira-boards';
import { JiraLoginUpdateSchema } from '@visor/shared/jira/jira-login';
import {
  JiraAssigneeInputSchema,
  JiraCommentInputSchema,
  JiraDescriptionInputSchema,
  JiraTransitionInputSchema,
} from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';
import { Hono } from 'hono';
import * as z from 'zod';

import { afterWrites, jsonBody, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ok, panelFailure, search, ticket } from '~/server/integrations/panel-http';
import type { Panels } from '~/server/integrations/panel-http';

import { JIRA_READ_FAILED } from './jira';

const ISSUE = '/jira/issues/:key';
const BOARD_ID = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const boardQuery = queryOf(z.object({ board: z.optional(BOARD_ID) }));
const boardParam = paramOf(z.object({ id: BOARD_ID }));

const reached = async ({ jira }: Panels, signal: AbortSignal) => {
  try {
    return await jira().connection(signal);
  } catch (error) {
    if (!(error instanceof RequestError)) throw error;

    return { connected: false, error: error.message };
  }
};

const connection = async (panels: Panels, signal: AbortSignal): Promise<JiraConnection> => {
  const [answer, login] = await Promise.all([reached(panels, signal), panels.jiraLogins.view()]);

  return { ...answer, ...(login ? { login } : {}) };
};

const attachmentParam = paramOf(z.object({ id: z.string().regex(JIRA_ATTACHMENT_ID) }));

const image = async (read: () => Promise<{ body: ArrayBuffer; type: string }>) => {
  try {
    const { body, type } = await read();

    return new Response(body, {
      headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' },
    });
  } catch (error) {
    if (error instanceof RequestError) throw error;

    return new Response(null, { status: 404 });
  }
};

export const createJiraImageRoutes = ({ jira }: Panels) =>
  new Hono<ApiEnv>()
    .get('/jira/avatar', (c) =>
      image(() => jira().avatar(c.req.query('u') ?? '', c.req.raw.signal)),
    )
    .get(JIRA_ATTACHMENT_ROUTE, attachmentParam, (c) =>
      image(() => jira().attachment(c.req.valid('param').id, c.req.raw.signal)),
    );

export type JiraImagesApp = ReturnType<typeof createJiraImageRoutes>;

type JiraRouteOptions = {
  loginChanged?: () => void;
  assignmentChanged?: () => void;
  started?: (key: string) => Promise<boolean>;
};

const loginUpdate = jsonBody(JiraLoginUpdateSchema, {
  message: 'Give the https address of your Jira, the email you sign in with and an API token.',
});

export const createJiraRoutes = (
  panels: Panels,
  wrote: () => void,
  options: JiraRouteOptions = {},
) => {
  const { jira, jiraBoards: boards } = panels;

  return new Hono<ApiEnv>()
    .onError(panelFailure(JIRA_READ_FAILED))
    .use(`${ISSUE}/*`, afterWrites(wrote))
    .get('/jira/connection', async (c) => c.json(await connection(panels, c.req.raw.signal)))
    .post('/jira/connection', loginUpdate, async (c) => {
      await panels.jiraLogins.save(c.req.valid('json'));
      options.loginChanged?.();
      options.assignmentChanged?.();

      return c.json(await connection(panels, c.req.raw.signal));
    })
    .get('/jira/boards', async (c) => c.json(await boards.list(c.req.raw.signal)))
    .get('/jira/boards/search', search, async (c) => {
      const query = c.req.valid('query').q.trim();

      if (!query || query.length > 100 || /\p{Cc}/u.test(query)) {
        throw new RequestError('invalid-request', 'Search for up to 100 characters.');
      }

      return c.json(await boards.search(query, c.req.raw.signal));
    })
    .post('/jira/boards/refresh', async (c) => c.json(await boards.refresh(c.req.raw.signal)))
    .post('/jira/boards/:id/open', boardParam, async (c) =>
      c.json(await boards.open(c.req.valid('param').id, c.req.raw.signal)),
    )
    .post('/jira/boards/:id/default', boardParam, async (c) =>
      c.json(await boards.setDefault(c.req.valid('param').id, c.req.raw.signal)),
    )
    .get('/jira/issues/board', boardQuery, async (c) =>
      c.json(await jira().board(c.req.valid('query').board, c.req.raw.signal)),
    )
    .get('/jira/issues/board/subtasks', boardQuery, async (c) =>
      c.json(await jira().subtasks(c.req.valid('query').board, c.req.raw.signal)),
    )
    .get('/jira/issues/suggestions', boardQuery, async (c) =>
      c.json(await jira().suggestions(c.req.valid('query').board, c.req.raw.signal)),
    )
    .get('/jira/issues/search', search, async (c) =>
      c.json(await jira().search(c.req.valid('query').q, c.req.raw.signal)),
    )
    .get(ISSUE, ticket, async (c) => {
      const { key } = c.req.valid('param');

      const [detail, started] = await Promise.all([
        jira().issue(key, c.req.raw.signal),
        options.started ? options.started(key) : false,
      ]);

      return c.json({ ...detail, ...(started ? { started: true } : {}) });
    })
    .get(`${ISSUE}/users`, ticket, search, async (c) =>
      c.json(
        await jira().users(c.req.valid('param').key, c.req.valid('query').q, c.req.raw.signal),
      ),
    )
    .get(`${ISSUE}/transitions`, ticket, async (c) =>
      c.json(await jira().transitions(c.req.valid('param').key, c.req.raw.signal)),
    )
    .post(`${ISSUE}/comments`, ticket, jsonBody(JiraCommentInputSchema), async (c) => {
      await jira().comment(c.req.valid('param').key, c.req.valid('json').body);

      return c.json(ok);
    })
    .post(`${ISSUE}/description`, ticket, jsonBody(JiraDescriptionInputSchema), async (c) => {
      await jira().describe(c.req.valid('param').key, c.req.valid('json'));

      return c.json(ok);
    })
    .post(`${ISSUE}/transitions`, ticket, jsonBody(JiraTransitionInputSchema), async (c) => {
      await jira().transition(c.req.valid('param').key, c.req.valid('json').id);
      options.assignmentChanged?.();

      return c.json(ok);
    })
    .post(`${ISSUE}/assignee`, ticket, jsonBody(JiraAssigneeInputSchema), async (c) => {
      await jira().assign(c.req.valid('param').key, c.req.valid('json').accountId);
      options.assignmentChanged?.();

      return c.json(ok);
    });
};

export type JiraApp = ReturnType<typeof createJiraRoutes>;

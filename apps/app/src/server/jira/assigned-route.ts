import { JIRA_KEY, type JiraBoard } from '@visor/shared/jira-panel';
import {
  CreateTicketSchema,
  type WorkspaceRuntime,
  WorkspaceRuntimeInputSchema,
} from '@visor/shared/types';
import { type Context, Hono } from 'hono';
import * as z from 'zod';

import { type ApiEnv, jsonBody, noQuery, paramOf } from '@/lib/http/middleware.server';
import {
  JiraIntakeError,
  refreshAssignedTickets,
  startAssignedTicket,
} from '@/server/jira/intake.ts';
import type { JiraReader } from '@/server/jira/jira';
import type { TicketAdmission } from '@/server/jira/runtime';

type AssignedJira = {
  createTicket: TicketAdmission;
  readAssignedJiraTickets: JiraReader;
  readJiraBoard: () => Promise<JiraBoard>;
  /** Every conversation on the board, archived ones included. */
  boardKeys: () => Promise<ReadonlySet<string>>;
};

// A ticket already on the board, archived or not, isn't offered to start again.
const assignedRefresh = async (app: AssignedJira, c: Context<ApiEnv>) => {
  const candidates = await refreshAssignedTickets(c.req.raw.signal, (signal) =>
    app.readAssignedJiraTickets(signal),
  );

  if (!(await c.var.authorized()))
    return c.json({ error: 'Sign in to read assigned tickets.' }, 401);

  const started = await app.boardKeys();

  return c.json(candidates.filter((candidate) => !started.has(candidate.key)));
};

const assignedStart = async (
  app: AssignedJira,
  c: Context<ApiEnv>,
  key: string,
  workspaceRuntime: WorkspaceRuntime = 'host',
) => {
  const { authorized, session } = c.var;

  const ticket = await startAssignedTicket(
    key,
    async (input) => {
      if (!(await authorized())) throw new JiraIntakeError('Sign in again before starting.');

      // The source link is keyed on this exact ticket object, so pass the runtime beside it.
      return app.createTicket(input, session.owner, workspaceRuntime);
    },
    c.req.raw.signal,
    (signal) => app.readAssignedJiraTickets(signal),
    await app.readJiraBoard(),
  );

  return c.json(ticket, 201);
};

// A session that ends partway answers as signed out, whatever else went wrong.
const assigned = async <R>(c: Context<ApiEnv>, run: () => Promise<R>) => {
  try {
    return await run();
  } catch (error) {
    if (!(await c.var.authorized()))
      return c.json({ error: 'Sign in to read or start assigned tickets.' }, 401);

    if (error instanceof JiraIntakeError) return c.json({ error: error.message }, error.status);

    throw error;
  }
};

const noAssignedQuery = noQuery('Assigned Jira actions take no query parameters.');

/** Jira tickets assigned to the owner, refreshed or started only when the owner asks. */
export const createAssignedRoutes = (app: AssignedJira) =>
  new Hono<ApiEnv>()
    .get('/jira/assigned', noAssignedQuery, (c) => assigned(c, () => assignedRefresh(app, c)))
    .post(
      '/jira/:key/start',
      paramOf(z.object({ key: z.string().regex(JIRA_KEY) })),
      noAssignedQuery,
      jsonBody(WorkspaceRuntimeInputSchema, {
        message: 'Select a Jira ticket without replacing its source details.',
      }),
      (c) =>
        assigned(c, () =>
          assignedStart(app, c, c.req.param('key'), c.req.valid('json').workspaceRuntime),
        ),
    );

export const createTicketAdmissionRoutes = (app: AssignedJira) =>
  new Hono<ApiEnv>().post(
    '/tickets',
    jsonBody(CreateTicketSchema, { message: 'key, summary, and description are required.' }),
    async (c) => c.json(await app.createTicket(c.req.valid('json'), c.var.session.owner), 201),
  );

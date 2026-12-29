import { StartTicketInputSchema } from '@visor/shared/chats/chats';
import type { StartTicketInput } from '@visor/shared/chats/chats';
import { CreateTicketSchema } from '@visor/shared/chats/ticket';
import type { WorkspaceRuntimeInput } from '@visor/shared/chats/ticket';
import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod';

import { jsonBody, noQuery, paramOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { JiraIntakeError, refreshAssignedTickets } from '~/server/jira/intake.ts';
import type { JiraReader, JiraTicketReader } from '~/server/jira/jira';
import { startJiraTicket } from '~/server/jira/runtime';
import type { TicketAdmission } from '~/server/jira/runtime';

type AssignedJira = {
  createTicket: TicketAdmission;
  readAssignedJiraTickets: JiraReader;
  assignedTicketReader?: () => JiraTicketReader | undefined;
  beginAssignedRefresh: () => number;
  saveAssignedJiraCandidates: (
    run: number,
    candidates: { key: string; summary: string }[],
  ) => Promise<{ key: string; summary: string }[]>;
  readJiraBoard: () => Promise<JiraBoard>;
  boardKeys: () => Promise<ReadonlySet<string>>;
};

const assignedRefresh = async (app: AssignedJira, c: Context<ApiEnv>) => {
  const run = app.beginAssignedRefresh();

  const candidates = await refreshAssignedTickets(c.req.raw.signal, async (signal) =>
    app.readAssignedJiraTickets(signal, await app.readJiraBoard()),
  );

  if (!(await c.var.authorized())) {
    return c.json({ error: 'Sign in to read assigned tickets.' }, 401);
  }

  const saved = await app.saveAssignedJiraCandidates(run, candidates);

  const started = await app.boardKeys();

  return c.json(saved.filter((candidate) => !started.has(candidate.key)));
};

const refuseOldPlace = ({ workspaceRuntime }: WorkspaceRuntimeInput) => {
  if (workspaceRuntime) {
    throw new RequestError(
      'invalid-request',
      'This version of the app can’t say where a ticket runs any more. Update it, or start the ticket in Visor on your computer.',
    );
  }
};

const assignedStart = async (
  app: AssignedJira,
  c: Context<ApiEnv>,
  key: string,
  { vm, ...given }: StartTicketInput,
) => {
  refuseOldPlace(given);

  const { authorized, session } = c.var;

  const ticket = await startJiraTicket(app, key, {
    owner: session.owner,
    authorized,
    signal: c.req.raw.signal,
    start: { vm },
  });

  return c.json(ticket, 201);
};

const assigned = async <R>(c: Context<ApiEnv>, run: () => Promise<R>) => {
  try {
    return await run();
  } catch (error) {
    if (!(await c.var.authorized())) {
      return c.json({ error: 'Sign in to read or start assigned tickets.' }, 401);
    }

    if (error instanceof JiraIntakeError) return c.json({ error: error.message }, error.status);

    throw error;
  }
};

const noAssignedQuery = noQuery('Assigned Jira actions take no query parameters.');

export const createAssignedRoutes = (app: AssignedJira) =>
  new Hono<ApiEnv>()
    .get('/jira/assigned', noAssignedQuery, (c) => assigned(c, () => assignedRefresh(app, c)))
    .post(
      '/jira/:key/start',
      paramOf(z.object({ key: z.string().regex(JIRA_KEY) })),
      noAssignedQuery,
      jsonBody(StartTicketInputSchema, {
        message: 'Select a Jira ticket without replacing its source details.',
      }),
      (c) => assigned(c, () => assignedStart(app, c, c.req.param('key'), c.req.valid('json'))),
    );

export const createTicketAdmissionRoutes = (app: AssignedJira) =>
  new Hono<ApiEnv>().post(
    '/tickets',
    jsonBody(CreateTicketSchema, { message: 'key, summary, and description are required.' }),
    async (c) => {
      const { workspaceRuntime, ...ticket } = c.req.valid('json');

      refuseOldPlace({ workspaceRuntime });

      return c.json(await app.createTicket(ticket, c.var.session.owner), 201);
    },
  );

import type { Context } from '@earendil-works/chord/context';
import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { getLogger } from '@logtape/logtape';
import {
  CiJobsViewSchema,
  CiLogViewSchema,
  CiViewSchema,
  TicketExternalLinksSchema,
} from '@visor/shared/ci/view';
import { PULL_REQUEST_URL } from '@visor/shared/github';
import { ERROR_STATUS } from '@visor/shared/responses';
import { type Context as RouteContext, Hono } from 'hono';
import * as z from 'zod/mini';

import type { ApiEnv } from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';
import { abortable } from '@/server/cache/promises';
import { TICKET } from '@/server/conversations/paths';
import { CI_READ_DEADLINE_MS } from '@/server/github/commands';

import { CiViewError } from './ci-view';
import type { TicketCiReaders } from './ticket-ci';

const logger = getLogger(['visor', 'integrations', 'ticket-ci']);

type ReadRouteResult = { status: number; body: unknown };

type CiQuery = { pull: string | undefined; refresh: boolean };

type Read = (context: Context, query: CiQuery) => Promise<unknown>;

const numericId = (raw: string) => {
  const id = Number(raw);

  if (!/^[1-9]\d{0,15}$/.test(raw) || !Number.isSafeInteger(id))
    throw new CiViewError('invalid-request', 'CI IDs must be canonical positive safe integers.');

  return id;
};

const cancelled = (context: Context): ReadRouteResult => ({
  status:
    context.abortSignal?.reason instanceof Error &&
    context.abortSignal.reason.name === 'TimeoutError'
      ? 504
      : 499,
  body: { error: 'Ticket CI observation cancelled or its deadline exceeded.' },
});

const errorStatus = (error: unknown) => {
  if (error instanceof CiViewError) return ERROR_STATUS[error.code];

  if (error instanceof Error && error.name === 'TimeoutError') return 504;

  if (error instanceof Error && error.name === 'AbortError') return 499;

  return 503;
};

const errorMessage = (error: unknown, status: number) => {
  if (error instanceof CiViewError) return error.message;

  if (status === 504) return 'CI observation exceeded its deadline.';

  if (status === 499) return 'CI observation cancelled.';

  return 'Ticket CI observation is unavailable.';
};

// `pull` picks which of the conversation's pull requests the checks are for, and `refresh=1`
// skips the observation cache after an owner re-runs a workflow. Nothing else, and each once.
const readQuery = (params: URLSearchParams, ci: boolean): CiQuery => {
  const names = [...params.keys()];
  const pull = params.get('pull') ?? undefined;
  const refresh = params.get('refresh');

  if (
    !names.every((name) => ci && (name === 'pull' || name === 'refresh')) ||
    new Set(names).size !== names.length ||
    (pull !== undefined && !PULL_REQUEST_URL.test(pull)) ||
    (refresh !== null && refresh !== '1')
  )
    throw new CiViewError(
      'invalid-request',
      'Only a pull=<pull request URL> and refresh=1 are supported.',
    );

  return { pull, refresh: refresh === '1' };
};

// Reads one CI view, checking the session before and after it so a sign-out meanwhile wins.
const observe = async (
  request: Request,
  authorized: () => Promise<boolean>,
  read: Read,
  ci = true,
): Promise<ReadRouteResult> => {
  const context = withAbortSignal(
    AbortSignal.any([AbortSignal.timeout(CI_READ_DEADLINE_MS), request.signal]),
    BACKGROUND_CONTEXT,
  );

  const signedIn = () =>
    abortable(authorized(), context.abortSignal).catch(
      () => /* A failed session check cannot authorize a CI read. */ false,
    );

  const unauthorized = { status: 401, body: { error: 'Sign in to read this ticket.' } };

  if (context.abortSignal?.aborted) return cancelled(context);

  if (!(await signedIn())) return unauthorized;

  try {
    const result = await read(context, readQuery(new URL(request.url).searchParams, ci));

    if (!(await signedIn())) return unauthorized;

    context.abortSignal?.throwIfAborted();

    return { status: 200, body: result };
  } catch (error) {
    if (context.abortSignal?.aborted) return cancelled(context);

    if (!(await signedIn())) return unauthorized;

    const status = errorStatus(error);

    // The answer stays fixed; why the read failed, like gh missing or offline, goes to the log.
    if (status >= 500) logger.warn('A ticket CI read failed: {error}', { error });

    return { status, body: { error: errorMessage(error, status) } };
  }
};

// The client rejects an answer that fails its schema with a fixed message, so the log says which
// read and fields failed. Only paths and codes, since a field can hold a job's log.
const checkWire = (read: string, schema: z.core.$ZodType, body: unknown) => {
  const parsed = z.safeParse(schema, body);

  if (parsed.success) return;

  const issues = parsed.error.issues.map((issue) => ({
    path: issue.path.map(String).join('.'),
    code: issue.code,
  }));

  logger.warn('A ticket CI {read} answer fails its wire schema: {issues}', { read, issues });
};

/** A conversation's links and CI: its checks, a run's jobs and a job's log. */
export const createTicketCiRoutes = (readers: Pick<TicketCiReaders, 'ci' | 'links'>) => {
  const answer = async (
    c: RouteContext<ApiEnv>,
    [name, schema]: [string, z.core.$ZodType],
    read: Read,
    ci?: boolean,
  ) => {
    const { status, body } = await observe(c.req.raw, c.var.authorized, read, ci);

    if (status === 200) checkWire(name, schema, body);

    return json(status, body);
  };

  return new Hono<ApiEnv>()
    .get(`${TICKET}/links`, (c) =>
      answer(
        c,
        ['links', TicketExternalLinksSchema],
        (context) => readers.links(c.req.param('key'), context),
        false,
      ),
    )
    .get(`${TICKET}/ci`, (c) =>
      answer(c, ['checks', CiViewSchema], (context, { pull, refresh }) =>
        readers.ci.view(c.req.param('key'), context, pull, refresh),
      ),
    )
    .get(`${TICKET}/ci/runs/:run/jobs`, (c) =>
      answer(c, ['jobs', CiJobsViewSchema], (context, { pull, refresh }) =>
        readers.ci.jobs(c.req.param('key'), numericId(c.req.param('run')), context, pull, refresh),
      ),
    )
    .get(`${TICKET}/ci/runs/:run/jobs/:job/log`, (c) =>
      answer(c, ['log', CiLogViewSchema], (context, { pull, refresh }) =>
        readers.ci.log(
          c.req.param('key'),
          numericId(c.req.param('run')),
          numericId(c.req.param('job')),
          context,
          { refresh, pull },
        ),
      ),
    );
};

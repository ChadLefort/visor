import {
  GithubCommentInputSchema,
  GithubDescriptionInputSchema,
  GithubLabelChangeSchema,
  GithubMergeInputSchema,
  GithubPullChatQuerySchema,
  GithubPullQuerySchema,
  GithubPullsQuerySchema,
  GithubRerunInputSchema,
  GithubReviewerChangeSchema,
  GithubReviewInputSchema,
  GithubThreadInputSchema,
  GithubThreadReplySchema,
  GithubViewedInputSchema,
} from '@visor/shared/github/github';
import type {
  GithubOverview,
  GithubPull,
  GithubPulls,
  GithubPullsQuery,
} from '@visor/shared/github/github';
import { Hono } from 'hono';
import * as z from 'zod';

import { afterWrites, jsonBody, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { AVATAR_HOST } from '~/server/git/avatar-keys';
import { fetchImage, remoteImageResponse } from '~/server/images/remote-image';
import { ok, panelFailure, search, ticket } from '~/server/integrations/panel-http';
import type { Panels } from '~/server/integrations/panel-http';

import { GITHUB_READ_FAILED } from './failures';

const PULL = '/github/pulls/:owner/:name/:number';

const JOB = '/github/jobs/:owner/:name/:id';

const Name = z.string().regex(/^[\w.-]{1,100}$/);

const Id = (digits: number) =>
  z
    .string()
    .regex(new RegExp(`^\\d{1,${digits}}$`))
    .transform(Number);

const repository = ({ owner, name }: { owner: string; name: string }) => `${owner}/${name}`;

const repo = paramOf(z.object({ owner: Name, name: Name }).transform(repository));

const pull = paramOf(
  z
    .object({ owner: Name, name: Name, number: Id(9) })
    .transform((value) => ({ repository: repository(value), number: value.number })),
);

const job = paramOf(
  z
    .object({ owner: Name, name: Name, id: Id(20) })
    .transform((value) => ({ repository: repository(value), id: value.id })),
);

// GitHub photos come only from its avatar host, so the route can't be pointed anywhere else.
const githubAvatar = async (request: Request, url: string) => {
  const target = URL.canParse(url) ? new URL(url) : undefined;

  const image =
    target?.origin === AVATAR_HOST ? await fetchImage(target.href, request.signal) : undefined;

  return remoteImageResponse(image);
};

const githubImage = async (
  { github }: Panels,
  request: Request,
  pull: { repository: string; number: number; source: string },
) => {
  const image = await github.readImage(pull.repository, pull.number, pull.source, request.signal);

  if (!image) {
    return new Response(null, {
      status: 404,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }

  return new Response(image.bytes, {
    headers: {
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Content-Type': image.type,
      'Cache-Control': 'private, no-store',
    },
  });
};

export const createGithubImageRoutes = (panels: Panels) =>
  new Hono<ApiEnv>()
    .get(`${PULL}/image`, pull, (c) =>
      githubImage(panels, c.req.raw, {
        ...c.req.valid('param'),
        source: c.req.query('source') ?? '',
      }),
    )
    .get('/github/avatar', (c) => githubAvatar(c.req.raw, c.req.query('u') ?? ''));

export type GithubImagesApp = ReturnType<typeof createGithubImageRoutes>;

type LinkedPulls = () => Promise<ReadonlySet<string>>;

const markPull = (linked: ReadonlySet<string>) => (pull: GithubPull) => ({
  ...pull,
  linked: linked.has(pull.url),
});

const markPulls = (pulls: GithubPulls, linked: ReadonlySet<string>): GithubPulls => {
  const mark = markPull(linked);

  return { ...pulls, authored: pulls.authored.map(mark), reviewing: pulls.reviewing.map(mark) };
};

const listedPulls = async (
  github: Panels['github'],
  linkedPulls: LinkedPulls,
  signal: AbortSignal,
  state: GithubPullsQuery['state'],
): Promise<GithubPulls> => {
  const [pulls, linked] = await Promise.all([github.readPulls(signal, state), linkedPulls()]);

  return markPulls(pulls, linked);
};

const everyPull = async (
  github: Panels['github'],
  linkedPulls: LinkedPulls,
  signal: AbortSignal,
  state: GithubPullsQuery['state'],
): Promise<GithubPull[]> => {
  const [pulls, linked] = await Promise.all([github.readEveryPull(signal, state), linkedPulls()]);

  signal.throwIfAborted();

  return pulls.map(markPull(linked));
};

const overview = async (
  github: Panels['github'],
  linkedPulls: LinkedPulls,
  signal: AbortSignal,
): Promise<GithubOverview> => {
  const [data, linked] = await Promise.all([github.readOverview(signal), linkedPulls()]);

  signal.throwIfAborted();

  return {
    open: markPulls(data.open, linked),
    every: data.every.map(markPull(linked)),
    merged: markPulls(data.merged, linked),
  };
};

const createGithubReadRoutes = ({ github, pullChat }: Panels, linkedPulls: LinkedPulls) =>
  new Hono<ApiEnv>()
    .get('/github/overview', async (c) =>
      c.json(await overview(github, linkedPulls, c.req.raw.signal)),
    )
    .get('/github/pulls', queryOf(GithubPullsQuerySchema), async (c) =>
      c.json(await listedPulls(github, linkedPulls, c.req.raw.signal, c.req.valid('query').state)),
    )
    .get('/github/pulls/all', queryOf(GithubPullsQuerySchema), async (c) =>
      c.json(await everyPull(github, linkedPulls, c.req.raw.signal, c.req.valid('query').state)),
    )
    .get('/github/pulls/search', search, async (c) =>
      c.json(await github.searchPulls(c.req.valid('query').q, c.req.raw.signal)),
    )
    .get(PULL, pull, queryOf(GithubPullQuerySchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      return c.json(
        await github.readPull(repository, number, c.req.raw.signal, {
          fresh: c.req.valid('query').fresh === '1',
        }),
      );
    })
    .get(`${PULL}/diff`, pull, async (c) => {
      const { repository, number } = c.req.valid('param');

      return c.json(await github.readPullDiff(repository, number, c.req.raw.signal));
    })
    .get(`${PULL}/viewed`, pull, async (c) => {
      const { repository, number } = c.req.valid('param');

      return c.json(await github.readViewedFiles(repository, number, c.req.raw.signal));
    })
    .get(`${PULL}/chat`, pull, queryOf(GithubPullChatQuerySchema), async (c) => {
      const { repository, number } = c.req.valid('param');
      const guided = c.req.valid('query').kind === 'guided';

      return c.json(await pullChat(repository, number, guided, c.req.raw.signal));
    })
    .get(`${PULL}/reviewer-candidates`, pull, search, async (c) => {
      const { repository, number } = c.req.valid('param');

      return c.json(
        await github.readReviewerCandidates(
          repository,
          number,
          c.req.valid('query').q.slice(0, 100),
          c.req.raw.signal,
        ),
      );
    })
    .get('/github/repos/:owner/:name/labels', repo, async (c) =>
      c.json(await github.readLabels(c.req.valid('param'), c.req.raw.signal)),
    )
    .get('/github/tickets/:key/pulls', ticket, async (c) =>
      c.json(await github.readTicketPulls(c.req.valid('param').key, c.req.raw.signal)),
    );

const createGithubWriteRoutes = ({ github }: Panels) =>
  new Hono<ApiEnv>()
    .post(`${PULL}/comments`, pull, jsonBody(GithubCommentInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.comment(repository, number, c.req.valid('json').body);

      return c.json(ok);
    })
    // A description can be emptied, but a request without one changes nothing.
    .post(`${PULL}/description`, pull, jsonBody(GithubDescriptionInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.describe(repository, number, c.req.valid('json').body);

      return c.json(ok);
    })
    .post(`${PULL}/reviews`, pull, jsonBody(GithubReviewInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.review(repository, number, c.req.valid('json'));

      return c.json(ok);
    })
    .post(`${PULL}/viewed`, pull, jsonBody(GithubViewedInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');
      const { path, viewed } = c.req.valid('json');

      await github.setViewedFile(repository, number, path, viewed);

      return c.json(ok);
    })
    .post(`${PULL}/draft`, pull, async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.draft(repository, number);

      return c.json(ok);
    })
    .post(`${PULL}/ready`, pull, async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.ready(repository, number);

      return c.json(ok);
    })
    .post(`${PULL}/close`, pull, async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.close(repository, number);

      return c.json(ok);
    })
    .post(`${PULL}/reopen`, pull, async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.reopen(repository, number);

      return c.json(ok);
    })
    .post(`${PULL}/merge`, pull, jsonBody(GithubMergeInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      return c.json(await github.merge(repository, number, c.req.valid('json')));
    })
    .post(`${PULL}/labels`, pull, jsonBody(GithubLabelChangeSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.changeLabel(repository, number, c.req.valid('json'));

      return c.json(ok);
    })
    .post(`${PULL}/reviewers`, pull, jsonBody(GithubReviewerChangeSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.changeReviewer(repository, number, c.req.valid('json'));

      return c.json(ok);
    })
    .post(`${PULL}/threads/resolve`, pull, jsonBody(GithubThreadInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.resolveThread(repository, number, c.req.valid('json').thread);

      return c.json(ok);
    })
    .post(`${PULL}/threads/unresolve`, pull, jsonBody(GithubThreadInputSchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.unresolveThread(repository, number, c.req.valid('json').thread);

      return c.json(ok);
    })
    .post(`${PULL}/threads/reply`, pull, jsonBody(GithubThreadReplySchema), async (c) => {
      const { repository, number } = c.req.valid('param');

      await github.replyToThread(repository, number, c.req.valid('json'));

      return c.json(ok);
    });

const createGithubCiRoutes = ({ github }: Panels) =>
  new Hono<ApiEnv>()
    .get('/github/runs', async (c) => c.json(await github.readRuns(c.req.raw.signal)))
    .get('/github/runs/:owner/:name/:id', job, async (c) => {
      const { repository, id } = c.req.valid('param');

      return c.json(await github.readRun(repository, id, c.req.raw.signal));
    })
    .get(`${JOB}/log`, job, async (c) => {
      const { repository, id } = c.req.valid('param');

      return c.json(await github.readJobLog(repository, id, c.req.raw.signal));
    })
    .post(
      '/github/runs/:owner/:name/:id/rerun',
      job,
      jsonBody(GithubRerunInputSchema),
      async (c) => {
        const { repository, id } = c.req.valid('param');

        await github.rerunRun(repository, id, c.req.valid('json'));

        return c.json(ok);
      },
    )
    .post(`${JOB}/rerun`, job, async (c) => {
      const { repository, id } = c.req.valid('param');

      await github.rerunJob(repository, id);

      return c.json(ok);
    });

export const createGithubRoutes = (panels: Panels, wrote: () => void, linkedPulls: LinkedPulls) =>
  new Hono<ApiEnv>()
    .onError(panelFailure(GITHUB_READ_FAILED))
    .use('/github/*', afterWrites(wrote))
    .route('/', createGithubReadRoutes(panels, linkedPulls))
    .route('/', createGithubWriteRoutes(panels))
    .route('/', createGithubCiRoutes(panels));

export type GithubApp = ReturnType<typeof createGithubRoutes>;

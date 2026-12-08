import { GIT_API_ROOT, GIT_AVATAR_PATH, GIT_ROUTES, GitTargetSchema } from '@visor/shared/git/git';
import { parseRequest } from '@visor/shared/responses';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { jsonBody, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { remoteImageResponse } from '~/server/images/remote-image';

import { AVATAR_KEY } from './avatar-keys';
import type { GitService } from './service';

const at = (route: { path: string }) => route.path.slice(GIT_API_ROOT.length);
const AVATAR_ROUTE = `${GIT_AVATAR_PATH.slice(GIT_API_ROOT.length)}/:key`;

const targetOf = (query: Record<string, string | undefined>) =>
  parseRequest(
    GitTargetSchema,
    { key: query.key, folder: query.folder },
    'Name a conversation key or a Code directory.',
  );

const {
  status,
  file,
  graph,
  refs,
  authors,
  commit,
  commitFile,
  preview,
  action,
  undoList,
  undo,
  ask,
  commitMessage,
  resolve,
} = GIT_ROUTES;

export const createGitRoutes = (git: GitService) =>
  new Hono<ApiEnv>()
    .get(at(status), async (c) => c.json(await git.status(targetOf(c.req.query()))))
    // Loaded directly by <img>, which can't name a checkout.
    .get(
      AVATAR_ROUTE,
      paramOf(z.object({ key: z.string().check(z.regex(AVATAR_KEY)) })),
      async (c) => remoteImageResponse(await git.avatar(c.req.valid('param').key)),
    )
    .get(at(file), queryOf(file.query), async (c) => {
      const { path, side } = c.req.valid('query');

      return c.json(await git.file(targetOf(c.req.query()), path, side));
    })
    .get(at(graph), queryOf(graph.query), async (c) =>
      c.json(await git.graph(targetOf(c.req.query()), c.req.valid('query'))),
    )
    .get(at(refs), queryOf(refs.query), async (c) =>
      c.json(await git.refs(targetOf(c.req.query()), c.req.valid('query'))),
    )
    .get(at(authors), queryOf(authors.query), async (c) =>
      c.json(await git.authors(targetOf(c.req.query()), c.req.valid('query'))),
    )
    .get(at(commit), queryOf(commit.query), async (c) =>
      c.json(await git.commit(targetOf(c.req.query()), c.req.valid('query').id)),
    )
    .get(at(commitFile), queryOf(commitFile.query), async (c) => {
      const { id, path } = c.req.valid('query');

      return c.json(await git.commitFile(targetOf(c.req.query()), id, path));
    })
    .post(at(preview), jsonBody(preview.body), async (c) =>
      c.json(await git.preview(targetOf(c.req.query()), c.req.valid('json'))),
    )
    .post(at(action), jsonBody(action.body), async (c) =>
      c.json(await git.action(targetOf(c.req.query()), c.req.valid('json'))),
    )
    .get(at(undoList), async (c) => c.json(await git.undoList(targetOf(c.req.query()))))
    .post(at(undo), jsonBody(undo.body), async (c) =>
      c.json(await git.undo(targetOf(c.req.query()), c.req.valid('json'))),
    )
    .post(at(ask), jsonBody(ask.body), async (c) =>
      c.json(await git.ask(targetOf(c.req.query()), c.req.valid('json'), c.var.session.owner)),
    )
    .post(at(commitMessage), jsonBody(commitMessage.body), async (c) =>
      c.json(
        await git.commitMessage(targetOf(c.req.query()), c.req.valid('json'), c.req.raw.signal),
      ),
    )
    .post(at(resolve), jsonBody(resolve.body), async (c) =>
      c.json(await git.resolve(targetOf(c.req.query()), c.req.valid('json').hashes)),
    );

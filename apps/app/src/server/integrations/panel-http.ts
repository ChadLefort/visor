import { getLogger } from '@logtape/logtape';
import { JIRA_KEY } from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';
import type { ErrorHandler } from 'hono';
import * as z from 'zod';

import { failure, paramOf, queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import type { createGithubPanel } from '~/server/github/panel';
import { GithubError } from '~/server/github/panel-reads';
import type { createPullChat } from '~/server/github/pull-chat';
import type { JiraView } from '~/server/jira/board-reads';
import type { JiraBoards } from '~/server/jira/boards';
import { JiraError } from '~/server/jira/panel';

export type Panels = {
  github: ReturnType<typeof createGithubPanel>;
  pullChat: ReturnType<typeof createPullChat>;
  jira: () => JiraView;
  jiraBoards: JiraBoards;
};

// What's typed into a search box; left out, it searches for nothing, and given twice, the first.
export const search = queryOf(
  z.object({
    q: z
      .union([z.string(), z.array(z.string()).transform((values) => values[0] ?? '')])
      .default(''),
  }),
);

export const ticket = paramOf(z.object({ key: z.string().regex(JIRA_KEY) }));

export const ok = { ok: true } as const;

// What GitHub or Jira says went wrong answers as a bad gateway; anything else is logged and
// answers with the integration's hint at the usual cause.
export const panelFailure =
  (fallback: string): ErrorHandler<ApiEnv> =>
  (error, c) => {
    if (error instanceof RequestError || error.name === 'AbortError') return failure(error, c);

    if (error instanceof GithubError || error instanceof JiraError) {
      if (error.cause) {
        getLogger(['visor', 'integrations', 'panel']).warn('{message}: {error}', {
          message: error.message,
          error: error.cause,
        });
      }

      return json(502, { error: error.message });
    }

    getLogger(['visor', 'integrations', 'panel']).error('Panel request failed: {error}', { error });

    return json(502, { error: fallback });
  };

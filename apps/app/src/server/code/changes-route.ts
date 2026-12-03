import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod';

import { queryOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownedEventStream } from '~/lib/http/response.server';
import type { StreamHooks } from '~/lib/http/response.server';

import type { ChangeListener } from './directory-changes';
import type { createCodeView } from './view';

type Code = ReturnType<typeof createCodeView>;

// Lists of paths aren't much. Past this the client isn't reading: the stream ends, and it looks
// again when it's back.
const MAX_BACKLOG_BYTES = 256 * 1024;

// A named event, unlike the terminal's comment, since the page's stream goes by what it hears.
const PING = `event: ${SSE_EVENTS.ping}\ndata:\n\n`;

const oneDirectory = { error: 'Provide one directory.' };

const ChangesQuerySchema = z.object({
  folder: z.string(oneDirectory).min(1, oneDirectory).max(4096, oneDirectory),
});

type Watch = (listener: ChangeListener) => () => void;

const events = (request: Request, watch: Watch, hooks: StreamHooks) =>
  ownedEventStream(
    request,
    hooks,
    { backlog: MAX_BACKLOG_BYTES, ping: PING },
    ({ send, write, close }) => {
      const stop = watch({
        change: (changes) => send(SSE_EVENTS.change, JSON.stringify(changes)),
        ended: close,
      });

      // Headers go out with the first bytes, and the page counts on them to know it's connected.
      write(PING);

      return stop;
    },
  );

// oxlint-disable-next-line visor/comments
/**
 * What changes on disk in a directory the Code view knows, as paths and never contents, while a page
 * has a file open there. It's the index's own watcher, so what Git ignores never comes through.
 */
export const createCodeChangeRoutes = (code: Code, hooks: (c: Context<ApiEnv>) => StreamHooks) =>
  new Hono<ApiEnv>().get(EDITOR_API_PATHS.changes, queryOf(ChangesQuerySchema), async (c) =>
    events(c.req.raw, await code.changes(c.req.valid('query').folder), hooks(c)),
  );

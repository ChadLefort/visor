import { CodeLspMessageSchema } from '@visor/shared/code/code';
import { EDITOR_API_PATHS } from '@visor/shared/code/paths';
import { WorkflowControlError } from '@visor/shared/responses';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import { Hono } from 'hono';
import type { Context } from 'hono';
import * as z from 'zod';

import { jsonBody, paramOf } from '~/lib/http/middleware.server';
import type { ApiEnv } from '~/lib/http/middleware.server';
import { ownedEventStream } from '~/lib/http/response.server';
import type { OwnedEvents, StreamHooks } from '~/lib/http/response.server';

import type { createCodeView } from '../view';
import { noServerReason } from './servers';
import type { LanguageServer, LspSessions } from './sessions';

type Code = ReturnType<typeof createCodeView>;

// A whole file at a time, as a save does, with room for what JSON escapes.
const MAX_MESSAGE_BYTES = 6 * 1024 * 1024;

const MAX_BACKLOG_BYTES = 8 * 1024 * 1024;

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

type StreamContext = {
  sessions: LspSessions;
  folder: string;
  language: string;
  server: LanguageServer | undefined;
  hooks: StreamHooks;
};

const named = ({ name }: LanguageServer) => (name ? `${name} language server` : 'language server');

const openSession = (
  { send, close }: OwnedEvents,
  { sessions, folder, language, server }: Omit<StreamContext, 'hooks'>,
) => {
  const refuse = (reason?: string) => {
    send(SSE_EVENTS.unavailable, JSON.stringify({ reason }));
    close();

    return () => {};
  };

  if (!server) return refuse(noServerReason(language));

  if (sessions.keepsStopping(folder, server)) return refuse(`The ${named(server)} keeps stopping.`);

  let id: string;

  try {
    id = sessions.open(folder, server, {
      message: (text) => send(SSE_EVENTS.message, JSON.stringify(text)),
      ended: (exited) => {
        if (exited) {
          send(SSE_EVENTS.unavailable, JSON.stringify({ reason: `The ${named(server)} stopped.` }));
        }

        close();
      },
    });
  } catch {
    return refuse(`The ${named(server)} couldn’t start.`);
  }

  send(SSE_EVENTS.session, JSON.stringify(id));

  return () => sessions.close(id);
};

const events = (request: Request, { hooks, ...context }: StreamContext) =>
  ownedEventStream(request, hooks, { backlog: MAX_BACKLOG_BYTES }, (events) =>
    openSession(events, context),
  );

/**
 * Language servers for the in-app editor, one per open connection, in a folder the Code view knows.
 * Messages are checked and passed on untouched, and never logged, since they hold what's in files;
 * Copilot's start is the one filled in. `find` is the app's `languageServer`, and a test's own
 * stand-in, so a test never starts the real Copilot by leaving it out.
 */
export const createLspRoutes = (
  code: Code,
  sessions: LspSessions,
  hooks: (c: Context<ApiEnv>) => StreamHooks,
  find: (language: string) => Promise<LanguageServer | undefined>,
) =>
  new Hono<ApiEnv>()
    .get(EDITOR_API_PATHS.lspEvents, async (c) => {
      const folder = c.req.query('folder') ?? '';
      const language = c.req.query('language') ?? '';

      if (!(await code.folders()).some((item) => item.path === folder)) {
        throw invalid('Choose a project, repository or worktree.');
      }

      const server = await find(language);

      return events(c.req.raw, { sessions, folder, language, server, hooks: hooks(c) });
    })
    .post(
      EDITOR_API_PATHS.lspSession,
      paramOf(z.object({ id: z.string().regex(/^[0-9a-f-]{36}$/) })),
      jsonBody(CodeLspMessageSchema, {
        message: 'A language server message is text.',
        limit: MAX_MESSAGE_BYTES,
      }),
      async (c) => {
        const { id } = c.req.valid('param');
        const { message } = c.req.valid('json');
        const folder = sessions.folder(id);

        if (!folder) return c.json({ error: 'That language server has stopped.' }, 410);

        // Some messages name no file, so the folder itself is asked about on every one, and a
        // session for one the Code view no longer has, like a removed ticket's worktree, ends.
        if (!(await code.allowed(folder))) {
          sessions.close(id);

          return c.json({ error: 'That folder is no longer in the Code view.' }, 410);
        }

        const checked = await sessions.check(id, message, (file) => code.listed(folder, file));

        if (checked === undefined) {
          throw invalid('That isn’t a file in this folder, or Git ignores it.');
        }

        if (!(await sessions.write(id, checked))) {
          return c.json(
            { error: 'That language server stopped before accepting the message.' },
            410,
          );
        }

        return c.json({ ok: true });
      },
    );

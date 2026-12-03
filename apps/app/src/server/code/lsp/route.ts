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
  { sessions, folder: directory, language, server }: Omit<StreamContext, 'hooks'>,
) => {
  const refuse = (reason?: string) => {
    send(SSE_EVENTS.unavailable, JSON.stringify({ reason }));
    close();

    return () => {};
  };

  if (!server) return refuse(noServerReason(language));

  if (sessions.keepsStopping(directory, server)) {
    return refuse(`The ${named(server)} keeps stopping.`);
  }

  let id: string;

  try {
    id = sessions.open(directory, server, {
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

// oxlint-disable-next-line visor/comments
/**
 * Language servers for the in-app editor, one per open connection, in a directory the Code view knows.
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
      const directory = c.req.query('folder') ?? '';
      const language = c.req.query('language') ?? '';

      if (!(await code.folders()).some((item) => item.path === directory)) {
        throw invalid('Choose a project, repository or worktree.');
      }

      const server = await find(language);

      return events(c.req.raw, { sessions, folder: directory, language, server, hooks: hooks(c) });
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
        const directory = sessions.folder(id);

        if (!directory) return c.json({ error: 'That language server has stopped.' }, 410);

        // oxlint-disable-next-line visor/comments
        // Some messages name no file, so the directory itself is asked about on every one, and a
        // session for one the Code view no longer has, like a removed ticket's worktree, ends.
        if (!(await code.allowed(directory))) {
          sessions.close(id);

          return c.json({ error: 'That directory is no longer in the Code view.' }, 410);
        }

        const checked = await sessions.check(id, message, (file) => code.listed(directory, file));

        if (checked === undefined) {
          throw invalid('That isn’t a file in this directory, or Git ignores it.');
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

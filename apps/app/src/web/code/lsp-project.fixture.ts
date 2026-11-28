import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Page } from '@playwright/test';
import { SSE_EVENTS } from '@visor/shared/transport';

import type { StreamHooks } from '~/lib/http/response.server';
import { mountRoutes } from '~/lib/http/routes.fixture';
import { createLspRoutes } from '~/server/code/lsp/route';
import { withoutCopilot } from '~/server/code/lsp/servers.fixture';
import type { LanguageServer } from '~/server/code/lsp/sessions';
import { createTrackedLspSessions } from '~/server/code/lsp/sessions.fixture';
import type { Application } from '~/server/runtime/application.ts';

const COPILOT = new URL('./copilot-server.fixture.ts', import.meta.url).pathname;

// Never the real Copilot, which would call GitHub: a stand-in for the tests that want one.
const findServer =
  (copilot: boolean) =>
  async (language: string): Promise<LanguageServer | undefined> => {
    if (language !== 'copilot' || !copilot) return withoutCopilot(language);

    return { name: 'GitHub Copilot', provider: 'copilot', command: [process.execPath, COPILOT] };
  };

const hooks = (): StreamHooks => ({ streams: new Set(), authorized: async () => true });

const messageOf = async (request: Request) => {
  const { message } = (await request.clone().json()) as { message: string };

  return JSON.parse(message) as { method?: string; id?: unknown };
};

type ProjectOptions = {
  /** The project's files, by path, with a strict tsconfig.json over `src` added. */
  files: Record<string, string>;
  /** What the Code view lists, as anything Git ignores isn't. */
  listed: string[];
  copilot?: boolean;
};

/**
 * A real folder behind the real language server route, its checks and TypeScript's own server,
 * with only the Code view's list of files faked. It answers the page's code requests in the test,
 * the language server's stream too, and keeps the methods the page sent.
 */
export const lspProject = async ({ files, listed, copilot = false }: ProjectOptions) => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'pi-lsp-browser-')));

  await writeFile(
    join(folder, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
  );

  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(folder, path)), { recursive: true });
    await writeFile(join(folder, path), text);
  }

  const code = {
    folders: async () => [{ path: folder, name: 'project', detail: '', terminal: 'home' }],
    allowed: async (path: string) => path === folder,
    listed: async (_folder: string, path: string) => listed.includes(path),
  } as unknown as Application['code'];

  const sessions = createTrackedLspSessions();

  const routes = mountRoutes(
    '/api/code',
    createLspRoutes(code, sessions, hooks, findServer(copilot)),
  );

  const sent: string[] = [];
  // A request for `method` waits at the server until the test lets it go, and its id is kept.
  const hold: { method?: string; until?: Promise<void>; id?: unknown } = {};
  const holdSaves: { wait?: Promise<void> } = {};

  const serveLsp = async (request: Request) => {
    if (request.method === 'POST') {
      const { method, id } = await messageOf(request);

      if (method) sent.push(method);

      if (method === hold.method) {
        hold.id = id;
        await hold.until;
      }
    }

    return routes.fetch(request);
  };

  const fileAt = async (path: string) => {
    const text = await readFile(join(folder, path), 'utf8');

    return { path, text, size: 0, revision: String(Bun.hash(text)) };
  };

  // With the same check as the real save: a revision that's moved on stops it.
  const saveFile = async (request: Request) => {
    const { path, text, revision } = (await request.json()) as {
      path: string;
      text: string;
      revision?: string;
    };

    await holdSaves.wait;

    if (revision && revision !== (await fileAt(path)).revision)
      return Response.json({ error: 'This file changed on disk.' }, { status: 409 });

    await writeFile(join(folder, path), text);

    return Response.json(await fileAt(path));
  };

  const handleRequest = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/file' && request.method === 'POST') return saveFile(request);

    if (pathname.startsWith('/api/code/lsp/')) return serveLsp(request);

    if (pathname === '/api/code/tree')
      return Response.json({ files: listed.map((path) => ({ path })), truncated: false });

    if (pathname === '/api/code/file')
      return Response.json(await fileAt(searchParams.get('path') ?? ''));

    return undefined;
  };

  return {
    folder,
    handleRequest,
    sessions,
    sent,
    hold,
    holdSaves,
    onDisk: (path: string) => readFile(join(folder, path), 'utf8'),
    writeOnDisk: (path: string, text: string) => writeFile(join(folder, path), text),
    close: async () => {
      sessions.closeAll();
      await rm(folder, { recursive: true, force: true });
    },
  };
};

/**
 * Watches the language server's stream as the page gets it, from before the page opens, so
 * `answerArrives(hold)` resolves once the page has had the server's answer to the held request.
 * Anything the page does with it is done before the next command reaches it.
 */
export const watchStream = async (page: Page) => {
  const session = await page.context().newCDPSession(page);

  await session.send('Network.enable');

  return {
    answerArrives: (hold: { id?: unknown }) =>
      new Promise<void>((resolve) => {
        const heard = ({ eventName, data }: { eventName: string; data: string }) => {
          if (eventName !== SSE_EVENTS.message || hold.id === undefined) return;

          const answer = JSON.parse(JSON.parse(data) as string) as { id?: unknown };

          if (answer.id !== hold.id) return;

          session.off('Network.eventSourceMessageReceived', heard);
          resolve();
        };

        session.on('Network.eventSourceMessageReceived', heard);
      }),
  };
};

import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { Page } from '@playwright/test';
import { applyCodeEdits } from '@visor/shared/code/code';
import type { CodeReplaceFile, CodeReplaceResult } from '@visor/shared/code/code';
import { ChannelMessageEventSchema, MULTIPLEX_EVENTS } from '@visor/shared/streams/multiplex';
import { SSE_EVENTS } from '@visor/shared/streams/transport';
import * as z from 'zod/mini';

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
  files: Record<string, string>;
  listed: string[];
  copilot?: boolean;
};

export const lspProject = async ({ files, listed, copilot = false }: ProjectOptions) => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'pi-lsp-browser-')));

  await writeFile(
    join(directory, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { strict: true }, include: ['src'] }),
  );

  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(directory, path)), { recursive: true });
    await writeFile(join(directory, path), text);
  }

  const code = {
    folders: async () => [{ path: directory, name: 'project', detail: '', terminal: 'home' }],
    allowed: async (path: string) => path === directory,
    listed: async (_directory: string, path: string) => listed.includes(path),
  } as unknown as Application['code'];

  const sessions = createTrackedLspSessions();

  const routes = mountRoutes(
    '/api/code',
    createLspRoutes(code, sessions, hooks, findServer(copilot)),
  );

  const sent: string[] = [];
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
    const text = await readFile(join(directory, path), 'utf8');

    return { path, text, size: 0, revision: String(Bun.hash(text)) };
  };

  const saveFile = async (request: Request) => {
    const { path, text, revision } = (await request.json()) as {
      path: string;
      text: string;
      revision?: string;
    };

    await holdSaves.wait;

    if (revision && revision !== (await fileAt(path)).revision) {
      return Response.json({ error: 'This file changed on disk.' }, { status: 409 });
    }

    await writeFile(join(directory, path), text);

    return Response.json(await fileAt(path));
  };

  const replaceIn = async ({
    path,
    revision,
    edits,
  }: CodeReplaceFile): Promise<CodeReplaceResult> => {
    await holdSaves.wait;

    const file = await fileAt(path);

    if (revision !== file.revision) {
      return { path, ok: false, reason: 'changed', message: 'This file changed on disk.' };
    }

    await writeFile(join(directory, path), applyCodeEdits(file.text, edits));

    return { path, ok: true, revision: (await fileAt(path)).revision, size: 0 };
  };

  const replaceFiles = async (request: Request) => {
    const { files: changes } = (await request.json()) as { files: CodeReplaceFile[] };

    return Response.json({ files: await Promise.all(changes.map(replaceIn)) });
  };

  const handleRequest = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/file' && request.method === 'POST') return saveFile(request);

    if (pathname === '/api/code/replace') return replaceFiles(request);

    if (pathname.startsWith('/api/code/lsp/')) return serveLsp(request);

    if (pathname === '/api/code/tree') {
      return Response.json({ files: listed.map((path) => ({ path })), truncated: false });
    }

    if (pathname === '/api/code/file') {
      return Response.json(await fileAt(searchParams.get('path') ?? ''));
    }

    return undefined;
  };

  return {
    folder: directory,
    handleRequest,
    sessions,
    sent,
    hold,
    holdSaves,
    onDisk: (path: string) => readFile(join(directory, path), 'utf8'),
    writeOnDisk: (path: string, text: string) => writeFile(join(directory, path), text),
    close: async () => {
      sessions.closeAll();
      await rm(directory, { recursive: true, force: true });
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
          if (hold.id === undefined) return;

          const payload =
            eventName === MULTIPLEX_EVENTS.channelEvent
              ? z.safeParse(ChannelMessageEventSchema, JSON.parse(data)).data
              : undefined;

          const innerEvent = payload ? payload.event : eventName;
          const innerData = payload ? payload.data : data;

          if (innerEvent !== SSE_EVENTS.message) return;

          const answer = JSON.parse(JSON.parse(innerData) as string) as { id?: unknown };

          if (answer.id !== hold.id) return;

          session.off('Network.eventSourceMessageReceived', heard);
          resolve();
        };

        session.on('Network.eventSourceMessageReceived', heard);
      }),
  };
};

export const content = (page: Page) => page.locator('.cm-content');

export const texts = (page: Page, selector: string) => page.locator(selector).allTextContents();

export const asked = (sent: string[], method: string) =>
  sent.filter((name) => name === method).length;

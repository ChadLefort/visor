import { join, normalize } from 'node:path';

import type { Server } from 'bun';

import { buildsFolder, type Built } from './browser-builds.fixture';

export const pageHtml = ({ script, styles }: Built, withStyles: boolean) =>
  [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    ...(withStyles ? styles : []).map((style) => `<link rel="stylesheet" href="/build/${style}">`),
    `</head><body><div id="root"></div><script type="module" src="/build/${script}"></script>`,
    '</body></html>',
  ].join('');

export type HandleRequest = (
  request: Request,
) => Response | undefined | Promise<Response | undefined>;

/**
 * A test's loopback server: `/build/` serves the run's builds, a request the page's routes send on
 * (a stream) goes to the test's fake backend, newest first, and
 * anything else gets the page the test opened, so a fixture that routes or reloads at another path
 * still loads.
 */
export const startFixtureServer = () => {
  const files = join(buildsFolder(), 'files');
  const state: { html: string; handlers: HandleRequest[] } = { html: '', handlers: [] };

  const answer = async (request: Request) => {
    for (const handle of state.handlers.toReversed()) {
      const response = await handle(request);

      if (response) return response;
    }

    return Response.json({ error: 'No fake answers this stream' }, { status: 404 });
  };

  const server: Server<undefined> = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    // An open stream stays open as long as the test keeps it.
    idleTimeout: 0,
    fetch: async (request) => {
      const { pathname } = new URL(request.url);

      if (pathname.startsWith('/build/')) {
        const file = Bun.file(join(files, normalize(pathname.slice('/build/'.length))));

        return (await file.exists()) ? new Response(file) : new Response(null, { status: 404 });
      }

      if (pathname.startsWith('/api/')) return answer(request);

      return new Response(state.html, { headers: { 'content-type': 'text/html' } });
    },
  });

  return {
    server,
    show: (html: string) => {
      state.html = html;
    },
    handlers: state.handlers,
  };
};

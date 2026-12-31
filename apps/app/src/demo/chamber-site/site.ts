import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname } from 'node:path';

import { BOARD_HOST } from '../open-ticket';
import type { BoardPreview } from '../open-ticket';
import { BILLING } from '../usage-takes';
import { LOOK_HEAD, serveLook } from './look';

const ICON =
  "<svg width='32' height='32' xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='7' fill='#0b1a2b'/><ellipse cx='11' cy='16' rx='4.5' ry='9' fill='none' stroke='#38b0ff' stroke-width='3'/><ellipse cx='21.5' cy='16' rx='4.5' ry='9' fill='none' stroke='#ff9a3c' stroke-width='3'/></svg>";

const page = (title: string, body: string, current = '') => {
  const link = (path: string, name: string) =>
    `<a href="${path}"${path === current ? ' aria-current="page"' : ''}>${name}</a>`;

  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="icon" href="/icon.svg">${LOOK_HEAD}</head><body><header class="site-header"><a class="logo" href="/">Test Chambers</a><nav aria-label="Main">${link('/chambers', 'Chambers')}${link('/billing', 'Billing')}${link('/login', 'Log on')}</nav></header><main class="page">${body}</main></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
};

const HOME = `<section class="hero"><div class="scene" data-scene="portals"></div><h1>Testing made simple, one chamber at a time.</h1><p class="lede">Book a chamber, follow every test live and never lose a cube again.</p><div class="actions"><a class="button" href="/chambers">See the chambers</a><a class="button quiet" href="/login">Log on</a></div></section>`;

const LOGIN = `<section class="sign-in"><form><h1>Log on</h1><p class="lede">Welcome back to Test Chambers.</p><label>Email <input type="email" name="email" autocomplete="username"></label><label>Password <input type="password" name="password" autocomplete="current-password"></label><button class="button" type="submit">Log on</button></form><div class="scene" data-scene="cake"></div></section>`;

const CHAMBERS = `<style>
:root{--brand:var(--blue)}
h1{margin:0}
.chamber-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:16px}
.chamber{min-width:0;padding:16px}
.chamber-testing{border-color:var(--brand)}
.chamber-missing{border-color:var(--red)}
@media (max-width:720px){.chamber-testing{order:-1}}
</style><h1>Chamber status</h1><p class="lede">6 chambers · 1 in test</p><section class="chamber-grid" aria-label="Chambers">
<article class="chamber chamber-ready"><h2>Chamber 01</h2><p class="state">Ready</p><p>Floor panels calibrated</p></article>
<article class="chamber chamber-testing"><h2>Chamber 04</h2><p class="state">In test</p><p>Subject: Chell, 12 min in</p></article>
<article class="chamber chamber-cleaning"><h2>Chamber 07</h2><p class="state">Being cleaned</p><p>Back in 20 min</p></article>
<article class="chamber chamber-missing"><h2>Chamber 09</h2><p class="state">Cake missing</p><p>Closed until it’s found</p></article>
<article class="chamber chamber-ready"><h2>Chamber 11</h2><p class="state">Ready</p><p>Light bridge repaired</p></article>
<article class="chamber chamber-ready"><h2>Chamber 12</h2><p class="state">Ready</p><p>Cubes restocked</p></article>
</section><style id="live"></style><script>
let opened = false;
new EventSource('/chambers/style').onmessage = ({ data }) => {
  const draw = () => { document.getElementById('live').textContent = JSON.parse(data); };
  if (opened) glide(draw);
  else draw();
  opened = true;
};
</script>`;

const IN_TEST_RULE = /\.chamber-testing \{[^}]*\}/;

const followStyle = (stylesheet: string, signal: AbortSignal) =>
  new Response(
    new ReadableStream<string>({
      start: async (controller) => {
        const send = async () => {
          const rule = IN_TEST_RULE.exec(await readFile(stylesheet, 'utf8'))?.[0] ?? '';

          if (!signal.aborted) controller.enqueue(`data: ${JSON.stringify(rule)}\n\n`);
        };

        const watcher = watch(dirname(stylesheet), { signal }, () => void send());

        watcher.on('error', () => watcher.close());
        await send();
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream' } },
  );

export const startDemoSite = (stylesheet: string, port = 0, board?: BoardPreview) =>
  Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch: (request, server) => {
      const { hostname, pathname } = new URL(request.url);

      const look = serveLook(pathname);

      if (look) return look;

      if (pathname === '/icon.svg') {
        return new Response(ICON, { headers: { 'Content-Type': 'image/svg+xml' } });
      }

      if (board && hostname === BOARD_HOST) {
        if (pathname === '/chambers/live') {
          server.timeout(request, 0);

          return board.changes(request.signal);
        }

        if (pathname === '/chambers/09/cake' && request.method === 'DELETE') {
          board.missCake();

          return new Response(null, { status: 204 });
        }

        if (pathname === '/chambers/09/cake' && request.method === 'PUT') {
          board.deliverCake();

          return new Response(null, { status: 204 });
        }

        return board.page();
      }

      if (pathname === '/login') return page('Log on · Test Chambers', LOGIN, pathname);

      if (pathname === '/chambers/style') {
        server.timeout(request, 0);

        return followStyle(stylesheet, request.signal);
      }

      if (pathname === '/billing') return page('Billing · Test Chambers', BILLING, pathname);

      if (pathname === '/chambers') {
        return page('Chamber status · Test Chambers', CHAMBERS, pathname);
      }

      return page('Test Chambers', HOME);
    },
  });

// Two fixture sites for the iPhone app's site browser: a signed-in web client and its API at a
// `.localhost` address a phone can't reach, as behind a dev proxy. The API lets in only the
// client's origin, with credentials, and signs the page in with a JSON post and a cookie, which
// takes a preflight.
import * as z from 'zod/mini';

import type { DevServer } from '~/server/browser/dev-servers';

const SESSION = 'chamber-session';

const STYLE = `*{box-sizing:border-box}
body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1f2328;background:#f4f5f7}
header{display:flex;justify-content:space-between;padding:14px 24px;background:#fff;border-bottom:1px solid #e1e4e8}
main{padding:24px;min-height:200vh}
.wide{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;min-width:1100px}
.wide section{padding:16px;background:#fff;border:1px solid #e1e4e8;border-radius:12px}
@media (max-width:720px){.wide{grid-template-columns:1fr;min-width:0}}
code{word-break:break-all}`;

const SCRIPT = (
  api: string,
) => `const show = (id, text) => { document.getElementById(id).textContent = text; };
show('cookie', document.cookie || '(none)');
const measure = () => {
  show('width', String(window.innerWidth));
  show('height', String(window.innerHeight));
};
measure();
window.addEventListener('resize', measure);
// iOS WebKit can fire resize before innerWidth takes the new size, which the visual viewport then reports.
visualViewport.addEventListener('resize', measure);
window.addEventListener('scroll', () => show('scrolled', String(Math.round(window.scrollY))));
show('scrolled', '0');
show('agent', navigator.userAgent);
const login = new XMLHttpRequest();
login.open('POST', '${api}/login');
login.withCredentials = true;
login.setRequestHeader('Content-Type', 'application/json');
login.onload = () =>
  fetch('${api}/chambers', { credentials: 'include' })
    .then((response) => response.json())
    .then(
      (body) => show('api', body.chambers.join(', ')),
      (error) => show('api', 'failed: ' + error),
    );
login.onerror = () => show('api', 'login failed');
login.send(JSON.stringify({ subject: 'chell' }));`;

const ICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#2f6feb"/></svg>';

const page = (title: string, body: string) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><link rel="icon" type="image/svg+xml" href="/favicon.svg"><link rel="stylesheet" href="/assets/app.css"></head><body><header><strong>Enrichment Center</strong><a href="/logout">Log out</a></header><main>${body}</main></body></html>`,
    { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );

const LOGIN =
  '<form method="post" action="/login"><h1>Log on</h1><label>Subject <input name="subject" value="chell"></label><button type="submit">Log on</button></form><p><a href="/observation">Observation deck</a></p>';

const OBSERVATION =
  '<style>body{background:#0d1117;color:#e6edf3}header{background:#161b22;border-color:#30363d}a{color:#58a6ff}</style><h1>Observation deck</h1><p>The lights are dimmed for testing.</p>';

const BOARD =
  '<h1>Chamber board</h1><div class="wide"><section><h2>Cookie</h2><code id="cookie"></code></section><section><h2>API</h2><p id="api">loading</p></section><section><h2>Width</h2><p id="width"></p></section><section><h2>Height</h2><p id="height"></p></section><section><h2>Scrolled</h2><p id="scrolled"></p></section><section><h2>Agent</h2><code id="agent"></code></section></div><script src="/assets/app.js"></script>';

const signedIn = (request: Request) =>
  (request.headers.get('cookie') ?? '').split(/;\s*/).includes(`${SESSION}=chell`);

const redirect = (location: string, cookie?: string) =>
  new Response(null, {
    status: 303,
    headers: { Location: location, ...(cookie ? { 'Set-Cookie': cookie } : {}) },
  });

const client = (api: () => string) => (request: Request) => {
  const url = new URL(request.url);

  if (url.pathname === '/favicon.svg') {
    return new Response(ICON, { headers: { 'Content-Type': 'image/svg+xml' } });
  }

  if (url.pathname === '/assets/app.css') {
    return new Response(STYLE, { headers: { 'Content-Type': 'text/css' } });
  }

  if (url.pathname === '/assets/app.js') {
    return new Response(SCRIPT(api()), { headers: { 'Content-Type': 'text/javascript' } });
  }

  if (url.pathname === '/login' && request.method === 'POST') {
    return redirect(`${url.origin}/`, `${SESSION}=chell; Path=/; SameSite=Lax`);
  }

  if (url.pathname === '/logout') return redirect('/login', `${SESSION}=; Path=/; Max-Age=0`);

  if (url.pathname === '/login') return page('Log on', LOGIN);

  if (url.pathname === '/observation') return page('Observation deck', OBSERVATION);

  return signedIn(request) ? page('Chamber board', BOARD) : redirect('/login');
};

const API_SESSION = 'chamber-api-session';

const apiServer = (client: () => string) =>
  Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const headers: Record<string, string> =
        request.headers.get('origin') === client()
          ? {
              'Access-Control-Allow-Origin': client(),
              'Access-Control-Allow-Credentials': 'true',
              Vary: 'Origin',
            }
          : { Vary: 'Origin' };

      if (request.method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            ...headers,
            'Access-Control-Allow-Methods': 'GET, POST',
            'Access-Control-Allow-Headers': 'content-type',
          },
        });
      }

      if (new URL(request.url).pathname === '/login') {
        const subject = z.object({ subject: z.string() }).safeParse(await request.json())
          .data?.subject;

        return new Response(null, {
          status: 204,
          headers: {
            ...headers,
            'Set-Cookie': `${API_SESSION}=${subject}; Path=/; HttpOnly; SameSite=Lax`,
          },
        });
      }

      return (request.headers.get('cookie') ?? '').split(/;\s*/).includes(`${API_SESSION}=chell`)
        ? Response.json({ chambers: ['Chamber 01', 'Chamber 04', 'Chamber 07'] }, { headers })
        : Response.json({ error: 'Log on first.' }, { status: 401, headers });
    },
  });

const PROXIED = [
  { host: 'proxy.visor', path: 'dashboard/', title: 'Proxy dashboard' },
  { host: 'test-436.board.aperture', title: 'Chamber board' },
  { host: 'test-436.docs.aperture', title: 'Chamber docs' },
  { host: 'test-441.board.aperture', title: 'Cake counter' },
];

export const startDemoSites = () => {
  const app = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: client(() => apiUrl) });
  const api = apiServer(() => `http://localhost:${app.port}`);
  const apiUrl = `http://chamber-api.localhost:${api.port}`;

  const servers: DevServer[] = [
    {
      port: app.port ?? 0,
      url: `http://localhost:${app.port}/`,
      title: 'Enrichment Center',
      command: 'bun',
      icon: `http://localhost:${app.port}/favicon.svg`,
    },
    ...PROXIED.map(({ host, path = '', title }) => ({
      port: app.port ?? 0,
      url: `http://${host}.localhost:${app.port}/${path}`,
      title,
      command: 'traefik',
      icon: `http://${host}.localhost:${app.port}/favicon.svg`,
    })),
    {
      port: api.port ?? 0,
      url: `${apiUrl}/`,
      title: 'Chamber API',
      command: 'bun',
      service: 'chamber-api',
    },
  ];

  return {
    servers,
    stop: () => Promise.all([app.stop(true), api.stop(true)]),
  };
};

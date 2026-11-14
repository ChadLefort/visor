// What the browser pane's start page offers: web servers listening on this machine, like a
// project's dev server, found from the owner's listening ports and checked over HTTP.

import type { DevServer } from '@visor/shared/dev-servers';
import { PROXY_DASHBOARD_HOST } from '@visor/shared/managed-protocol';
import { decodeHTML, decodeHTMLAttribute } from 'entities';

import { BACKEND_PORT, DEMO_PORT } from '@/lib/ports.server';
import { fetchImage } from '@/server/images/remote-image';
import { capture } from '@/server/processes/capture';

/** Visor's own ports: the backend, the demo, and the desktop app's browser debugging. */
const SKIPPED = new Set([BACKEND_PORT, DEMO_PORT, 9222, 9433]);

/** Apps pick random ports from here; dev servers use fixed ones below it. */
const EPHEMERAL = 49_152;

/** Things macOS and browsers listen with, which aren't anyone's dev server. */
const SYSTEM = new Set(['ControlCenter', 'rapportd', 'sharingd', 'Google Chrome', 'Safari']);

const MAX_SERVERS = 24;
const PROBE_MS = 800;
const TITLE_BYTES = 65_536;

/** `host` is where to reach it: Vite on macOS listens on IPv6 loopback only. */
type Listening = { port: number; command: string; host: string };

const reachable = (address: string) =>
  address === '[::1]' || address === '[::]' ? '[::1]' : '127.0.0.1';

/** Ports from `lsof -F pcn` output: a `c` line names the process, `n` lines its listening sockets. */
export const listeningPorts = (output: string): Listening[] => {
  const ports = new Map<number, Listening>();
  let command = '';

  for (const line of output.split('\n')) {
    if (line.startsWith('c')) command = line.slice(1);

    const port = line.startsWith('n') ? Number(/:(\d+)$/.exec(line)?.[1]) : Number.NaN;

    // Loopback or every interface; one bound to another address isn't local.
    const address = /^n(\*|127\.0\.0\.1|\[::1\]|\[::\]|localhost):/.exec(line)?.[1];
    const local = address !== undefined;

    const candidate =
      port >= 1024 && port < EPHEMERAL && !SKIPPED.has(port) && !SYSTEM.has(command);

    if (local && candidate && !ports.has(port))
      ports.set(port, { port, command, host: reachable(address) });
  }

  return [...ports.values()];
};

// HTMLRewriter hands over text and attributes as written, entities and all.
export const pageTitle = (html: string) => {
  const chunks: string[] = [];
  let done = false;

  new HTMLRewriter()
    .on('title', {
      text: (text) => {
        if (done) return;

        chunks.push(text.text);
        done = text.lastInTextNode;
      },
    })
    .transform(html);

  return decodeHTML(chunks.join('')).trim().slice(0, 200);
};

type IconLink = { href: string; type: string; sizes: string };

// Sharpest first: a vector icon, then the largest of the sizes listed.
const iconScore = (link: IconLink) => {
  if (/svg/i.test(link.type) || /\.svg(?:$|\?)/i.test(link.href)) return Infinity;

  return Math.max(0, ...link.sizes.split(/\s+/).map((size) => Number.parseInt(size) || 0));
};

/** Where a page's icon is: its sharpest `<link rel="icon">`, or `/favicon.ico` as browsers assume. */
export const iconAddress = (html: string, page: string) => {
  const links: IconLink[] = [];

  new HTMLRewriter()
    .on('link[href]', {
      element: (link) => {
        const read = (name: string) => decodeHTMLAttribute(link.getAttribute(name) ?? '');

        if (!read('rel').toLowerCase().split(/\s+/).includes('icon') || !read('href')) return;

        links.push({ href: read('href'), type: read('type'), sizes: read('sizes') });
      },
    })
    .transform(html);

  const href = links.toSorted((a, b) => iconScore(b) - iconScore(a))[0]?.href;

  try {
    return new URL(href ?? '/favicon.ico', page).href;
  } catch {
    // A malformed page icon falls back to the site's conventional favicon.

    return new URL('/favicon.ico', page).href;
  }
};

// A page to open counts; an API, a database or a socket that doesn't speak HTTP drops out.
const probe = async ({ port, command, host }: Listening, signal: AbortSignal) => {
  const url = `http://localhost:${port}/`;

  try {
    const response = await fetch(`http://${host}:${port}/`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]),
      redirect: 'manual',
      headers: { accept: 'text/html' },
    });

    const redirect = response.status >= 300 && response.status < 400;

    if (!redirect && !(response.headers.get('content-type') ?? '').includes('html'))
      return undefined;

    // A server that answers with an error still runs; it just has no title to show.
    const html = response.ok ? (await response.text()).slice(0, TITLE_BYTES) : '';
    const icon = iconAddress(html, url);

    const loads = await fetchImage(icon, AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]));

    return { port, url, title: pageTitle(html), command, ...(loads ? { icon } : {}) };
  } catch {
    // Only responding local web servers belong in discovery results.

    return undefined;
  }
};

type Request = (url: string, init: RequestInit) => Promise<Response>;

/**
 * The managed proxy's dashboard while the proxy runs. The proxy holds port 80, below the ports
 * discovery lists, so this is the only entry for it.
 */
export const proxyDashboard = async (
  signal: AbortSignal,
  request: Request = fetch,
): Promise<DevServer | undefined> => {
  try {
    const response = await request('http://127.0.0.1/dashboard/', {
      signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]),
      redirect: 'manual',
      headers: { host: PROXY_DASHBOARD_HOST, accept: 'text/html' },
    });

    await response.body?.cancel();

    if (!response.ok) return undefined;

    return {
      port: 80,
      url: `http://${PROXY_DASHBOARD_HOST}/dashboard/`,
      title: 'Proxy dashboard',
      command: 'traefik',
    };
  } catch {
    // Nothing on port 80, or something that isn't the proxy, has no dashboard to offer.

    return undefined;
  }
};

const runLsof = async (signal: AbortSignal) => {
  const uid = process.getuid?.();

  const { stdout } = await capture(
    [
      'lsof',
      '-nP',
      '-iTCP',
      '-sTCP:LISTEN',
      ...(uid === undefined ? [] : ['-a', '-u', String(uid)]),
      '-F',
      'pcn',
    ],
    { stderr: 'ignore', signal },
  );

  return stdout;
};

/** The owner's local web servers, by port. Without `lsof` there are none to show. */
export const listDevServers = async (signal: AbortSignal): Promise<DevServer[]> => {
  const output = await runLsof(signal).catch(
    () => /* Without lsof there are no verified local listeners to advertise. */ '',
  );

  const ports = listeningPorts(output).slice(0, MAX_SERVERS);

  const found = await Promise.all([
    proxyDashboard(signal),
    ...ports.map((port) => probe(port, signal)),
  ]);

  return found
    .filter((server): server is DevServer => server !== undefined)
    .sort((a, b) => a.port - b.port);
};

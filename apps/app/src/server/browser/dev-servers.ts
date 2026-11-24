// What the browser pane's start page offers: web servers listening on this machine, like a
// project's dev server, found from the owner's listening ports and the managed proxy's routes, and
// checked over HTTP.

import { PROXY_DASHBOARD_HOST, proxyRouteService } from '@visor/shared/managed-services';
import { isVisorPage, VISOR_TITLE } from '@visor/shared/sites';
import { decodeHTML, decodeHTMLAttribute } from 'entities';
import * as z from 'zod/mini';

import { BACKEND_PORT, DEMO_PORT } from '@/lib/ports.server';
import { fetchImage } from '@/server/images/remote-image';
import { capture } from '@/server/processes/capture';
import { BOOTSTRAP_PORT } from '@/server/sharing/bootstrap';

/**
 * A web server listening on this machine, like a project's dev server. `icon` is the page's favicon
 * when it loads.
 */
export type DevServer = {
  port: number;
  url: string;
  title: string;
  command: string;
  icon?: string;
  /** The managed workspace service a proxy route reaches, like `teacher-api`. */
  service?: string;
};

/**
 * Visor's own ports: the backend, the demo, the phone's first plain HTTP page, and the desktop app's
 * browser debugging.
 */
const SKIPPED = new Set([BACKEND_PORT, DEMO_PORT, BOOTSTRAP_PORT, 9222, 9433]);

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

const servesPage = (response: Response) =>
  (response.headers.get('content-type') ?? '').includes('html');

// A server that answers with an error, or without a page, still runs; it just has no title to show.
const describePage = async (response: Response, url: string, signal: AbortSignal) => {
  const page = response.ok && servesPage(response);
  const html = page ? (await response.text()).slice(0, TITLE_BYTES) : '';
  const icon = iconAddress(html, url);

  if (!page) await response.body?.cancel();

  const loads = await fetchImage(icon, AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]));

  return { url, title: pageTitle(html), ...(loads ? { icon } : {}) };
};

const VisorManifestSchema = z.object({
  name: z.literal(VISOR_TITLE),
  short_name: z.literal(VISOR_TITLE),
});

/**
 * Another Visor on this machine, like an agent's demo or a backend built from another checkout,
 * which isn't a site of the owner's: its page looks like one, and it answers with Visor's app
 * manifest, which every Visor serves before anyone signs in. The title alone could be anyone's.
 */
const isVisor = async (
  { url, title }: { url: string; title: string },
  ask: (path: string) => Promise<Response>,
) => {
  if (!isVisorPage(title, url)) return false;

  try {
    const response = await ask('/manifest.webmanifest');

    if (!response.ok) {
      await response.body?.cancel();

      return false;
    }

    return VisorManifestSchema.safeParse(await response.json()).success;
  } catch {
    // One that won't say is treated as anyone's.

    return false;
  }
};

/**
 * A local port's server when it serves a page to open; an API, a database, a socket that doesn't
 * speak HTTP, or another Visor drops out.
 */
export const probePort = async (
  { port, command, host }: Listening,
  signal: AbortSignal,
  request: Request = fetch,
): Promise<DevServer | undefined> => {
  const ask = (path: string) =>
    request(`http://${host}:${port}${path}`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]),
      redirect: 'manual',
      headers: { accept: 'text/html' },
    });

  try {
    const response = await ask('/');
    const redirect = response.status >= 300 && response.status < 400;

    if (!redirect && !servesPage(response)) return undefined;

    const page = await describePage(response, `http://localhost:${port}/`, signal);

    if (await isVisor(page, ask)) return undefined;

    return { port, command, ...page };
  } catch {
    // Only responding local web servers belong in discovery results.

    return undefined;
  }
};

type Request = (url: string, init: RequestInit) => Promise<Response>;

// Loopback with the name in the Host header reaches the proxy without resolving `.localhost` names.
const askProxy = (host: string, path: string, signal: AbortSignal, request: Request) =>
  request(`http://127.0.0.1${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]),
    redirect: 'manual',
    headers: { host, accept: 'text/html' },
  });

/**
 * The managed proxy's dashboard while the proxy runs. The proxy holds port 80, below the ports
 * discovery lists, so this is the only entry for it.
 */
export const proxyDashboard = async (
  signal: AbortSignal,
  request: Request = fetch,
): Promise<DevServer | undefined> => {
  try {
    const response = await askProxy(PROXY_DASHBOARD_HOST, '/dashboard/', signal, request);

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

// The part of Traefik's `/api/rawdata` that says which names it routes, and where to.
const ProxyDataSchema = z.object({
  routers: z.optional(
    z.record(
      z.string(),
      z.object({
        rule: z.optional(z.string()),
        service: z.optional(z.string()),
        status: z.optional(z.string()),
      }),
    ),
  ),
  services: z.optional(
    z.record(
      z.string(),
      z.object({
        loadBalancer: z.optional(
          z.object({ servers: z.optional(z.array(z.object({ url: z.optional(z.string()) }))) }),
        ),
      }),
    ),
  ),
});

type ProxyData = z.infer<typeof ProxyDataSchema>;

/**
 * A name the managed proxy routes. `port` is the local port behind it, for a server on this machine,
 * and `service` the workspace service it reaches, when visor named the route.
 */
export type ProxyRoute = { host: string; port?: number; service?: string };

// Workspace routes match one `.localhost` name each. A rule that matches more has no single address
// to offer, and a name from a container's label that leaves this machine isn't a local server.
const HOST_RULE = /^Host\(`([a-z\d.-]+\.localhost)`\)$/;

// Host processes sit behind `host.docker.internal`; a container's own address isn't a local port.
const localPort = (url: string | undefined) => {
  try {
    const { hostname, port } = new URL(url ?? '');

    return hostname === 'host.docker.internal' && port ? Number(port) : undefined;
  } catch {
    return undefined;
  }
};

// A router names its service without the provider when both come from the same one.
const serviceOf = (name: string, service: string, { services }: ProxyData) =>
  services?.[service.includes('@') ? service : `${service}${name.slice(name.lastIndexOf('@'))}`];

/** The names the proxy routes to workspaces, from its `/api/rawdata`, without its own dashboard. */
export const proxyRoutes = (data: unknown): ProxyRoute[] => {
  const parsed = ProxyDataSchema.safeParse(data);

  if (!parsed.success) return [];

  const routes = new Map<string, ProxyRoute>();

  for (const [name, { rule = '', service = '', status }] of Object.entries(
    parsed.data.routers ?? {},
  )) {
    const host = HOST_RULE.exec(rule)?.[1];

    // Traefik's own services, like the dashboard's `api@internal`, aren't workspaces.
    if (!host || status !== 'enabled' || service.endsWith('@internal') || routes.has(host))
      continue;

    const port = localPort(serviceOf(name, service, parsed.data)?.loadBalancer?.servers?.[0]?.url);
    const managed = proxyRouteService(service || name);

    routes.set(host, { host, ...(port ? { port } : {}), ...(managed ? { service: managed } : {}) });
  }

  return [...routes.values()].sort((a, b) => a.host.localeCompare(b.host)).slice(0, MAX_SERVERS);
};

const readRoutes = async (signal: AbortSignal) => {
  try {
    const response = await askProxy(PROXY_DASHBOARD_HOST, '/api/rawdata', signal, fetch);

    return proxyRoutes(response.ok ? await response.json() : undefined);
  } catch {
    // Without the proxy there are no routes to list.

    return [];
  }
};

/** What Traefik answers for a route whose server is stopped or isn't answering. */
const UNREACHED = new Set([502, 503, 504]);

/**
 * A proxied name whose server answers, page or not: the proxy routes it, so it's a workspace's
 * service. The site list leaves out the ones its workspace names as APIs.
 */
export const probeRoute = async (
  { host, service }: ProxyRoute,
  signal: AbortSignal,
  request: Request = fetch,
): Promise<DevServer | undefined> => {
  try {
    const response = await askProxy(host, '/', signal, request);

    if (UNREACHED.has(response.status)) {
      await response.body?.cancel();

      return undefined;
    }

    const page = await describePage(response, `http://${host}/`, signal);

    if (await isVisor(page, (path) => askProxy(host, path, signal, request))) return undefined;

    return { port: 80, command: 'traefik', ...(service ? { service } : {}), ...page };
  } catch {
    // A proxy that stopped since it listed the route has nothing to offer for it.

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

const found = (servers: (DevServer | undefined)[]) =>
  servers.filter((server): server is DevServer => server !== undefined);

/**
 * The owner's local web servers: the proxy's names first, in name order, then the rest by port, so
 * the list holds still between looks. Without the proxy or `lsof`, that part has none to show.
 */
export const listDevServers = async (signal: AbortSignal): Promise<DevServer[]> => {
  const [output, routes] = await Promise.all([
    runLsof(signal).catch(
      () => /* Without lsof there are no verified local listeners to advertise. */ '',
    ),
    readRoutes(signal),
  ]);

  const ports = listeningPorts(output).slice(0, MAX_SERVERS);

  const [dashboard, proxied, direct] = await Promise.all([
    proxyDashboard(signal),
    Promise.all(routes.map((route) => probeRoute(route, signal))),
    Promise.all(ports.map((port) => probePort(port, signal))),
  ]);

  // A server the proxy reaches is listed under its proxy name, not again under its port.
  const behind = new Set(
    routes.flatMap(({ port }, index) => (port && proxied[index] ? [port] : [])),
  );

  return [
    ...found([dashboard, ...proxied]),
    ...found(direct)
      .filter(({ port }) => !behind.has(port))
      .sort((a, b) => a.port - b.port),
  ];
};

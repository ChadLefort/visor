import { PROXY_DASHBOARD_HOST } from '@visor/shared/cli/managed-services';

import { fetchPageIcon } from '~/server/images/remote-image';

import { listeningPorts, runLsof } from './listening-ports';
import type { Listening } from './listening-ports';
import { proxyRoutes } from './proxy-routes';
import type { ProxyRoute } from './proxy-routes';
import { iconAddress, isVisor, pageTitle } from './served-page';

export type DevServer = {
  port: number;
  behindProxy?: number;
  url: string;
  title: string;
  command: string;
  icon?: string;
  service?: string;
};

const MAX_SERVERS = 24;
const PROBE_MS = 800;
const TITLE_BYTES = 65_536;

const servesPage = (response: Response) =>
  (response.headers.get('content-type') ?? '').includes('html');

// A server that answers with an error, or without a page, still runs; it just has no title to show.
const describePage = async (response: Response, url: string, signal: AbortSignal) => {
  const page = response.ok && servesPage(response);
  const html = page ? (await response.text()).slice(0, TITLE_BYTES) : '';
  const icon = iconAddress(html, url);

  if (!page) await response.body?.cancel();

  const loads = await fetchPageIcon(
    icon,
    url,
    AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]),
  );

  return { url, title: pageTitle(html), ...(loads ? { icon } : {}) };
};

const probePort = async (
  { port, command, host }: Listening,
  signal: AbortSignal,
): Promise<DevServer | undefined> => {
  const ask = (path: string) =>
    fetch(`http://${host}:${port}${path}`, {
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
    return undefined;
  }
};

// Loopback with the name in the Host header reaches the proxy without resolving `.localhost` names.
const askProxy = (host: string, path: string, signal: AbortSignal) =>
  fetch(`http://127.0.0.1${path}`, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(PROBE_MS)]),
    redirect: 'manual',
    headers: { host, accept: 'text/html' },
  });

/**
 * The managed proxy's dashboard while the proxy runs. The proxy holds port 80, below the ports
 * discovery lists, so this is the only entry for it.
 */
const proxyDashboard = async (signal: AbortSignal): Promise<DevServer | undefined> => {
  try {
    const response = await askProxy(PROXY_DASHBOARD_HOST, '/dashboard/', signal);

    await response.body?.cancel();

    if (!response.ok) return undefined;

    return {
      port: 80,
      url: `http://${PROXY_DASHBOARD_HOST}/dashboard/`,
      title: 'Proxy dashboard',
      command: 'traefik',
    };
  } catch {
    return undefined;
  }
};

const readRoutes = async (signal: AbortSignal) => {
  try {
    const response = await askProxy(PROXY_DASHBOARD_HOST, '/api/rawdata', signal);

    return proxyRoutes(response.ok ? await response.json() : undefined).slice(0, MAX_SERVERS);
  } catch {
    return [];
  }
};

const UNREACHED = new Set([502, 503, 504]);

const probeRoute = async (
  { host, port, service }: ProxyRoute,
  signal: AbortSignal,
): Promise<DevServer | undefined> => {
  try {
    const response = await askProxy(host, '/', signal);

    if (UNREACHED.has(response.status)) {
      await response.body?.cancel();

      return undefined;
    }

    const page = await describePage(response, `http://${host}/`, signal);

    if (await isVisor(page, (path) => askProxy(host, path, signal))) return undefined;

    return {
      port: 80,
      command: 'traefik',
      ...(port ? { behindProxy: port } : {}),
      ...(service ? { service } : {}),
      ...page,
    };
  } catch {
    return undefined;
  }
};

const found = (servers: (DevServer | undefined)[]) =>
  servers.filter((server): server is DevServer => server !== undefined);

export const listDevServers = async (signal: AbortSignal): Promise<DevServer[]> => {
  const [output, routes] = await Promise.all([runLsof(signal).catch(() => ''), readRoutes(signal)]);

  const ports = listeningPorts(output).slice(0, MAX_SERVERS);

  const [dashboard, proxied, direct] = await Promise.all([
    proxyDashboard(signal),
    Promise.all(routes.map((route) => probeRoute(route, signal))),
    Promise.all(ports.map((port) => probePort(port, signal))),
  ]);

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

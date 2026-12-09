import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { sharedStatePath } from '@visor/cli-shared/cli/state';

import type { ProxyProbe } from './proxy';

type RouteFile = { http: { routers: object; services: Record<string, object> } };

// oxlint-disable-next-line visor/comments -- proxies already running mount this directory, so it can't move
// Written out here, not imported, so a test fails if the route files move.
export const routeDirectory = () => sharedStatePath('managed-proxy');

export const withoutComments = (text: string) =>
  text
    .split('\n')
    .filter((line) => !line.startsWith('#'))
    .join('\n');

const routeFiles = async () => {
  const directory = routeDirectory();
  const names = await readdir(directory).catch(() => []);

  return Promise.all(
    names
      .filter((name) => name.endsWith('.yaml'))
      .map(
        async (name) =>
          JSON.parse(withoutComments(await readFile(join(directory, name), 'utf8'))) as RouteFile,
      ),
  );
};

const enabled = (entries: [string, object][]) =>
  Object.fromEntries(
    entries.map(([name, value]) => [`${name}@file`, { ...value, status: 'enabled' }]),
  );

export const fakeTraefik = () => {
  const traefik = { unrouted: 0, status: 200, body: undefined as string | undefined, stale: false };

  const rawData = async () => {
    const routed = traefik.unrouted <= 0;

    traefik.unrouted -= 1;

    if (traefik.body !== undefined) return { status: traefik.status, body: traefik.body };

    const files = await routeFiles();
    const routers = enabled(files.flatMap((file) => Object.entries(file.http.routers)));

    const services = enabled(
      files.flatMap((file) =>
        Object.entries(file.http.services).map(([name, service]): [string, object] => [
          name,
          traefik.stale
            ? { ...service, loadBalancer: { servers: [{ url: 'http://old-target:9999' }] } }
            : service,
        ]),
      ),
    );

    return {
      status: traefik.status,
      body: JSON.stringify({ routers: routed ? routers : {}, services }),
    };
  };

  const probe: ProxyProbe = {
    rawData,
    sleep: () =>
      new Promise((resolve) => {
        setImmediate(resolve);
      }),
  };

  return Object.assign(traefik, { probe });
};

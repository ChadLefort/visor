import { expect, it } from 'bun:test';

import { PROXY_DASHBOARD_HOST } from '@visor/shared/cli/managed-services';

import { traefikRawData } from './traefik-raw-data';

it("reads Traefik's routes through its dashboard host and hands back any other status as it is", async () => {
  const body = JSON.stringify({ routers: {}, services: {} });
  let status = 200;

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) =>
      new URL(request.url).pathname === '/api/rawdata' &&
      request.headers.get('host') === PROXY_DASHBOARD_HOST
        ? new Response(body, { status })
        : new Response('Not found', { status: 404 }),
  });

  try {
    expect(await traefikRawData(server.port)).toEqual({ status: 200, body });

    status = 503;

    expect(await traefikRawData(server.port)).toEqual({ status: 503, body });
  } finally {
    await server.stop(true);
  }
});

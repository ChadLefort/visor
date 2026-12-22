import { get } from 'node:http';

import { PROXY_DASHBOARD_HOST } from '@visor/shared/cli/managed-services';

export type RawData = { status?: number; body: string } | undefined;

export const traefikRawData = (port = 80) =>
  new Promise<RawData>((resolve) => {
    const request = get(
      {
        host: '127.0.0.1',
        port,
        // oxlint-disable-next-line no-restricted-syntax -- Traefik's own API, not Visor's.
        path: '/api/rawdata',
        headers: { Host: PROXY_DASHBOARD_HOST },
        timeout: 2000,
      },
      (response) => {
        let body = '';

        response.setEncoding('utf8');
        response.on('error', () => resolve(undefined));
        response.on('data', (chunk: string) => {
          body += chunk;

          if (body.length > 1_000_000) {
            resolve(undefined);
            request.destroy();
          }
        });
        response.on('end', () => resolve({ status: response.statusCode, body }));
      },
    );

    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(undefined));
  });

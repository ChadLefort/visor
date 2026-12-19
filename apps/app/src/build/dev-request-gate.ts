import type { IncomingHttpHeaders } from 'node:http';

import { isApiPath } from '@visor/shared/navigation/web-shell';

import { rejectUntrustedRequest } from '~/server/auth/request-policy';

type DevRequest = {
  url?: string | undefined;
  method?: string | undefined;
  headers: IncomingHttpHeaders;
};

type DevResponse = {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  end(body: string): unknown;
};

// oxlint-disable-next-line visor/comments -- Vite runs its middleware ahead of Visor's handler
// Vite's dev server answers its own modules before Visor sees a request, so pages get the built
// server's Host and Origin checks here. The API checks its own, as in the built server, so what it
// serves cross-site, like the local launch and a diagram's Mermaid, reaches it.
export const devRequestGate =
  (config: { origin: string }) =>
  (request: DevRequest, response: DevResponse, next: () => void) => {
    if (isApiPath(new URL(request.url ?? '/', config.origin).pathname)) {
      next();

      return;
    }

    const headers = new Headers({ host: request.headers.host ?? '' });

    if (request.headers.origin) {
      headers.set('origin', request.headers.origin);
    }

    if (typeof request.headers['sec-fetch-site'] === 'string') {
      headers.set('sec-fetch-site', request.headers['sec-fetch-site']);
    }

    const rejected = rejectUntrustedRequest(
      new Request(config.origin, { headers, method: request.method }),
      config,
    );

    if (!rejected) {
      next();

      return;
    }

    response.statusCode = rejected.status;
    rejected.headers.forEach((value, name) => response.setHeader(name, value));
    void rejected.text().then((body) => response.end(body));
  };

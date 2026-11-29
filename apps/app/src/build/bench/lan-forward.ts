import { timingSafeEqual } from 'node:crypto';

const HEADER = 'x-visor-bench';

const carries = (request: Request, secret: Buffer) => {
  const given = Buffer.from(request.headers.get(HEADER) ?? '');

  return given.length === secret.length && timingSafeEqual(given, secret);
};

/**
 * The demo at `origin`, also at `hostname` on the LAN for a phone, letting in only requests with
 * this run's secret in `header`. The demo takes every request as its owner's, so nothing else on
 * the network may drive it, even sealed.
 */
export const forwardOnLan = (origin: string, hostname: string) => {
  const upstream = new URL(origin);
  const token = crypto.randomUUID();
  const secret = Buffer.from(token);

  const server = Bun.serve({
    hostname,
    port: 0,
    // Event streams stay open with nothing to send for longer than Bun's default allows.
    idleTimeout: 0,
    fetch: (request) => {
      if (!carries(request, secret)) return new Response(null, { status: 403 });

      // Only the path and query come from the request, so one like `//host/` or an absolute target
      // can't name another server.
      const { pathname, search } = new URL(request.url);
      const target = new URL(upstream);

      target.pathname = pathname;
      target.search = search;

      const headers = new Headers(request.headers);

      headers.delete(HEADER);
      headers.delete('host');

      if (headers.has('origin')) headers.set('origin', upstream.origin);

      return fetch(target, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
        signal: request.signal,
        decompress: false,
      });
    },
  });

  return {
    origin: `http://${hostname}:${server.port}`,
    header: `${HEADER}: ${token}`,
    stop: () => server.stop(true),
  };
};

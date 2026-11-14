import { join } from 'node:path';

import { clientAssetResponse } from '@/lib/http/client-assets.server';
import { getRuntimeConfig, onRuntimeClose } from '@/lib/runtime.server';
import { isApiPath } from '@/server/auth/request-policy';

import { BUILD } from './build';

type Entry = {
  fetch: (
    request: Request,
    options: { context: { clientAddress?: string } },
  ) => Response | Promise<Response>;
};

// What the demo imports as Vite and its config, under the bench's preload. The demo's runtime
// state lives on globalThis, so the production server bundle serves the demo's own runtime.
export default async () => ({});

/**
 * Serves the production build the way `serve.ts` does, on the demo's port. The bench's build, or
 * the one `DEMO_PRODUCTION_BUILD` names, like the end-to-end run's.
 */
export const createServer = async () => {
  const build = process.env.DEMO_PRODUCTION_BUILD ?? BUILD;
  const { default: entry }: { default: Entry } = await import(join(build, 'server/server.js'));
  const client = join(build, 'client');

  return {
    listen: () => {
      const { host, port } = getRuntimeConfig();

      const server = Bun.serve({
        hostname: host,
        port,
        idleTimeout: 0,
        async fetch(request, server) {
          const asset = isApiPath(new URL(request.url).pathname)
            ? undefined
            : await clientAssetResponse(request, client);

          return (
            asset ??
            entry.fetch(request, { context: { clientAddress: server.requestIP(request)?.address } })
          );
        },
      });

      onRuntimeClose(() => server.stop(true));

      return server;
    },
  };
};

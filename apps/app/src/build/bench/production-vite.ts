import { join } from 'node:path';

import { isApiPath } from '@visor/shared/navigation/web-shell';
import * as z from 'zod/mini';

import { clientAssetResponse } from '~/lib/http/client-assets.server';
import type ServerEntry from '~/server';
import { getRuntimeConfig, onRuntimeClose } from '~/server/runtime/runtime.server';

import { BUILD } from './build';

const ServerModuleSchema = z.object({
  default: z.custom<typeof ServerEntry>(
    (value) =>
      typeof value === 'object' &&
      value !== null &&
      'fetch' in value &&
      typeof value.fetch === 'function',
  ),
});

// What the demo imports as Vite and its config, under the bench's preload. The demo's runtime
// state lives on globalThis, so the production server bundle serves the demo's own runtime.
export default async () => ({});

export const createServer = async () => {
  const build = process.env.DEMO_PRODUCTION_BUILD ?? BUILD;

  const { default: entry } = ServerModuleSchema.parse(
    await import(join(build, 'server/server.js')),
  );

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

import { resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import { isApiPath } from '@visor/shared/web-shell';

import { clientAssetResponse } from '~/lib/http/client-assets.server';
import { securityHeaders } from '~/lib/http/response.server';
import { parseWebLaunchOptions, webLaunchHelp } from '~/server/auth/launch/web-launch-options';
import { rejectUntrustedRequest } from '~/server/auth/request-policy';
import { reuseWebBackend } from '~/server/auth/web-backend';
import { framePageResponse } from '~/server/frame/page';
import { FRAME_PAGE_ROOT } from '~/server/frame/page-root';

const options = parseWebLaunchOptions(process.argv.slice(2));
const logger = getLogger(['visor', 'runtime']);

if (options.help) {
  console.log(webLaunchHelp('start'));
  process.exit(0);
}

if (!(await reuseWebBackend({ open: options.open }))) {
  const clientRoot = resolve(import.meta.dir, 'dist/client');
  const entryPath = new URL('./dist/server/server.js', import.meta.url).href;

  const serverModule: unknown = await import(entryPath);

  const {
    default: entry,
    closeRuntime,
    enableRuntimeRestart,
    startRuntime,
    onRuntimeClose,
    getRuntimeConfig,
    bindRuntimeListener,
    openRuntimeBrowserAfterListen,
  } = serverModule as {
    default: {
      fetch: (
        request: Request,
        options: { context: { clientAddress?: string } },
      ) => Response | Promise<Response>;
    };
    openRuntimeBrowserAfterListen: () => Promise<unknown>;
    closeRuntime: () => Promise<void>;
    enableRuntimeRestart: () => void;
    startRuntime: () => Promise<unknown>;
    bindRuntimeListener: <T>(bind: () => T) => Promise<T>;
    onRuntimeClose: (callback: () => void | Promise<void>) => void;
    getRuntimeConfig: () => { host: string; port: number; origin: string };
  };

  let stopServer: () => void | Promise<void> = () => {};

  enableRuntimeRestart();
  onRuntimeClose(() => stopServer());
  await startRuntime();

  const config = getRuntimeConfig();

  const server = await bindRuntimeListener(() =>
    Bun.serve({
      hostname: config.host,
      port: config.port,
      // Streams send their own heartbeats; a run may take longer than Bun's default timeout.
      idleTimeout: 0,
      async fetch(request, server) {
        // The API checks its own Host, keys and Origin, and pages and assets are checked here.
        if (isApiPath(new URL(request.url).pathname)) {
          return entry.fetch(request, {
            context: { clientAddress: server.requestIP(request)?.address },
          });
        }

        const rejected = rejectUntrustedRequest(request, config);

        if (rejected) return rejected;

        const asset =
          (await framePageResponse(request, FRAME_PAGE_ROOT)) ??
          (await clientAssetResponse(request, clientRoot));

        if (asset) return asset;

        return entry.fetch(request, {
          context: { clientAddress: server.requestIP(request)?.address },
        });
      },
      error(error) {
        getLogger(['visor', 'http']).error('Visor request failed.', { error });

        return new Response('Internal server error.', { status: 500, headers: securityHeaders() });
      },
    }),
  );

  stopServer = () => server.stop(true);

  const close = () => {
    void closeRuntime().catch(() => {
      logger.error('Visor shutdown failed.');
      process.exitCode = 1;
    });
  };

  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  logger.info('Visor listening at {origin}', { origin: config.origin });

  if (options.open) {
    await openRuntimeBrowserAfterListen().catch(() => {
      getLogger(['visor', 'auth']).error(
        'Mac sign-in could not open. Use your password at the configured address.',
      );
    });
  }
}

import { resolve } from 'node:path';

import { getLogger } from '@logtape/logtape';
import * as z from 'zod/mini';

import { securityHeaders } from '~/lib/http/response.server';
import type * as ServerEntry from '~/server';
import { parseWebLaunchOptions, webLaunchHelp } from '~/server/auth/launch/web-launch-options';
import { reuseWebBackend } from '~/server/auth/web-backend';
import { FRAME_PAGE_ROOT } from '~/server/frame/page-root';
import { DesktopServerEntrySchema, listenerOptions } from '~/server/local-backend/application';

const exported = <T>() => z.custom<T>((value) => typeof value === 'function');

const ServerModuleSchema = z.extend(DesktopServerEntrySchema, {
  startRuntime: exported<() => Promise<unknown>>(),
  openRuntimeBrowserAfterListen: exported<typeof ServerEntry.openRuntimeBrowserAfterListen>(),
});

const options = parseWebLaunchOptions(process.argv.slice(2));
const logger = getLogger(['visor', 'runtime']);

if (options.help) {
  console.log(webLaunchHelp('start'));
  process.exit(0);
}

if (!(await reuseWebBackend({ open: options.open }))) {
  const clientRoot = resolve(import.meta.dir, 'dist/client');
  const entryPath = new URL('./dist/server/server.js', import.meta.url).href;

  const entry = ServerModuleSchema.parse(await import(entryPath));

  let stopServer: () => void | Promise<void> = () => {};

  entry.enableRuntimeRestart();
  entry.onRuntimeClose(() => stopServer());
  await entry.startRuntime();

  const config = entry.getRuntimeConfig();

  const server = await entry.bindRuntimeListener(() =>
    Bun.serve({
      ...listenerOptions({
        entry,
        state: { accepting: true, listener: undefined },
        config,
        clientRoot,
        frameRoot: FRAME_PAGE_ROOT,
      }),
      error(error) {
        getLogger(['visor', 'http']).error('Visor request failed.', { error });

        return new Response('Internal server error.', { status: 500, headers: securityHeaders() });
      },
    }),
  );

  stopServer = () => server.stop(true);

  const close = () => {
    void entry.closeRuntime().catch(() => {
      logger.error('Visor shutdown failed.');
      process.exitCode = 1;
    });
  };

  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  logger.info('Visor listening at {origin}', { origin: config.origin });

  if (options.open) {
    await entry.openRuntimeBrowserAfterListen().catch(() => {
      getLogger(['visor', 'auth']).error(
        'Mac sign-in could not open. Use your password at the configured address.',
      );
    });
  }
}

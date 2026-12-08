import { getLogger } from '@logtape/logtape';
import { createServer } from 'vite';

import developmentConfig from '../vite.config';
import * as runtime from './server/runtime/runtime.server';

const logger = getLogger(['visor', 'runtime']);
let closing: Promise<void> | undefined;

const close = () => {
  closing ??= runtime.closeRuntime().then(
    () => process.exit(0),
    () => {
      logger.error(
        'Development shutdown failed; no replacement will start. Ownership retained until this process exits.',
      );
      process.exitCode = 1;
      process.disconnect?.();
    },
  );
};

process.on('message', (message: unknown) => {
  if (message === 'drain-development') close();
});
process.on('disconnect', close);

try {
  // Vite's in-process config restart would reuse the stopped global SQLite owner.
  const server = await createServer({
    ...(await developmentConfig({ command: 'serve', mode: 'development' })),
    configFile: false,
  });

  await runtime.bindRuntimeListener(() => server.listen());
  server.printUrls();

  if (process.argv.includes('--open')) {
    await runtime.openRuntimeBrowserAfterListen().catch(() => {
      getLogger(['visor', 'auth']).error(
        'Mac sign-in could not open. Use your password at the configured address.',
      );
    });
  }
} catch (error) {
  await runtime.closeRuntime();
  throw error;
}

import { watch } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

import { parseWebLaunchOptions, webLaunchHelp } from './server/auth/launch/web-launch-options';
import { reuseWebBackend } from './server/auth/web-backend';
import { superviseDevelopment } from './server/development/supervisor';

const options = parseWebLaunchOptions(process.argv.slice(2));

if (options.help) {
  console.log(webLaunchHelp('dev'));
} else {
  await reuseWebBackend({ open: false, development: true });

  const supervisor = superviseDevelopment(
    {
      launch: (open) => {
        const child = Bun.spawn(
          [
            process.execPath,
            '--no-install',
            fileURLToPath(new URL('./dev-server.ts', import.meta.url)),
            ...(open ? ['--open'] : []),
          ],
          { stdin: 'ignore', stdout: 'inherit', stderr: 'inherit', ipc: () => {} },
        );

        return { exited: child.exited, stop: () => child.send('drain-development') };
      },
      log: console.log,
    },
    options.open,
  );

  const watches = [
    'src/server',
    'src/lib',
    '../../packages/shared/src',
    '../../packages/frame-shared/src',
  ].map((path) =>
    watch(new URL(`../${path}`, import.meta.url), { recursive: true }, (_event, filename) => {
      if (filename && !/\.(?:test|fixture)\.[^.]+$/.test(filename)) {
        supervisor.changed();
      }
    }),
  );

  watches.push(
    watch(new URL('../', import.meta.url), (_event, filename) => {
      if (filename === 'vite.config.ts') {
        supervisor.changed();
      }
    }),
    watch(new URL('./', import.meta.url), (_event, filename) => {
      if (filename === 'dev-server.ts') {
        supervisor.changed();
      }
    }),
  );

  const input = createInterface({ input: process.stdin });

  input.on('line', (line) => {
    if (line.trim() === 'r') {
      supervisor.restart();
    }
  });

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => supervisor.stop());
  }

  try {
    process.exitCode = await supervisor.exited;
  } finally {
    for (const watcher of watches) {
      watcher.close();
    }

    input.close();
  }
}

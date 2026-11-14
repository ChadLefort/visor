import { fileURLToPath } from 'node:url';

import { cliDoctorRules, doctorRules } from './doctor-rules';

const cwd = fileURLToPath(new URL('..', import.meta.url));
const flags = process.argv.slice(2);

if (flags.some((flag) => flag !== '--staged')) {
  console.error('Usage: bun run lint [--staged]');
  process.exit(2);
}

const doctorArgs = Object.entries(doctorRules).flatMap(([rule, severity]) => [
  '--rule',
  `${rule}: ${severity}`,
]);

// Doctor's rules run as a pass of their own, and a warning from either fails it.
const cliArgs = Object.entries(cliDoctorRules).flatMap(([rule, severity]) => [
  '--rule',
  `${rule}: ${severity}`,
]);

for (const args of [
  [],
  [
    ...doctorArgs,
    'apps/app/src',
    'apps/app/desktop',
    'apps/app/vite.config.ts',
    'apps/app/serve.ts',
    'apps/browser-extension',
    'apps/frame',
    'apps/site',
    'packages/editor',
    'packages/shared',
    'packages/testing',
    'packages/ui',
  ],
  [...cliArgs, 'apps/cli', 'packages/cli-shared'],
]) {
  const child = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      '--no-script',
      'lint',
      ...flags,
      '--max-warnings',
      '0',
      ...args,
    ],
    {
      cwd,
      // The canary needs lint's lifecycle set to bypass package-script dispatch.
      env: { ...process.env, npm_lifecycle_event: 'lint' },
      stdin: 'inherit',
      stdout: 'inherit',
      stderr: 'inherit',
    },
  );

  const interrupt = () => child.kill('SIGINT');
  const terminate = () => child.kill('SIGTERM');

  process.once('SIGINT', interrupt);
  process.once('SIGTERM', terminate);

  try {
    const exitCode = await child.exited;

    if (exitCode !== 0) {
      process.exitCode = exitCode;
      break;
    }
  } finally {
    process.removeListener('SIGINT', interrupt);
    process.removeListener('SIGTERM', terminate);
  }
}

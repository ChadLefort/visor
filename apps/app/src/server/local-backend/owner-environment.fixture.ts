import { enterOwnerEnvironment } from './owner-environment';

const captured = process.env.OWNER_SNAPSHOT;

if (process.argv[2] === 'enter') {
  const home = process.argv[3]!;
  const shell = process.argv[4]!;

  await enterOwnerEnvironment(() => ['--no-env-file', import.meta.path, 'ready'], {
    shell,
    resolveHome: async () => home,
    environment: { HOME: home, PATH: '/usr/bin:/bin' },
  });
} else {
  // oxlint-disable-next-line no-restricted-syntax -- A child that prints the HOME it was given, for the test to compare.
  console.log(JSON.stringify({ pid: process.pid, home: process.env.HOME, captured }));
}

import { DatabaseCliError, runDatabaseCli } from './commands';

try {
  await runDatabaseCli(process.argv.slice(2));
} catch (error) {
  console.error(
    error instanceof DatabaseCliError
      ? error.message
      : 'Database command failed. Check the path is a private Visor profile database.',
  );
  process.exitCode = 1;
}

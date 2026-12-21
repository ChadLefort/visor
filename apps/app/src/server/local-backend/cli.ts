import { reportCommandFailure } from '~/server/logging/logging';

import { BackendCliError } from './cli-error';
import { runBackendCli } from './commands';
import { BackendStartupRefusalError } from './startup-error';

const backendCliMain = async (args: string[]) => {
  try {
    await runBackendCli(args);
  } catch (error) {
    if (
      error instanceof BackendCliError ||
      error instanceof BackendStartupRefusalError ||
      (error instanceof Error &&
        (error.name === 'NewerStorageError' || error.name === 'UpgradeRequiredError'))
    ) {
      console.error(error.message);
      process.exitCode = 1;

      return;
    }

    await reportCommandFailure(
      'backend',
      'Visor backend command failed. Check the private profile, backend log, and port configuration. Use --help for accepted arguments.',
      error,
    );
  }
};

if (import.meta.main) await backendCliMain(process.argv.slice(2));

import { createErrorReporter } from './sentry';
import type { ErrorReporter } from './sentry';

declare global {
  // Run from source, the daemon and the server bundle each load this module, so share one reporter.
  var __visorErrorReporter: ErrorReporter | undefined;
}

export const errorReporter = (globalThis.__visorErrorReporter ??= createErrorReporter());

import { maskSecrets } from './secret-text';

/** The longest error message a report keeps, so a message that quotes content can't carry much of it. */
const MAX_MESSAGE = 500;

// A path in a home folder names the account and often a project, so it goes wherever one is named.
const HOME_PATH =
  /(?:\/Users|\/home)\/[^\s'"`:)]+|\/root\b[^\s'"`:)]*|[A-Za-z]:\\Users\\[^\s'"`:)]+/g;

const scrubText = (text: string) => maskSecrets(text.replace(HOME_PATH, '~')).slice(0, MAX_MESSAGE);

// A stack frame is Visor's own code, so its file's name stays and the folders it sits in don't.
const scrubFile = (path: string) =>
  path.replace(HOME_PATH, (home) => `~/…/${home.split(/[\\/]/).at(-1)}`);

/** The parts of a Sentry event the scrub reads, so the browser's and the server's events both fit. */
export type ReportEvent = {
  message?: string | undefined;
  logentry?: { message?: string | undefined; params?: unknown } | undefined;
  exception?:
    | {
        values?:
          | {
              value?: string | undefined;
              stacktrace?:
                | {
                    frames?:
                      | {
                          filename?: string | undefined;
                          abs_path?: string | undefined;
                          vars?: unknown;
                          pre_context?: unknown;
                          context_line?: unknown;
                          post_context?: unknown;
                        }[]
                      | undefined;
                  }
                | undefined;
            }[]
          | undefined;
      }
    | undefined;
  contexts?: Record<string, unknown> | undefined;
  request?: unknown;
  user?: unknown;
  server_name?: unknown;
  breadcrumbs?: unknown;
  extra?: unknown;
  modules?: unknown;
};

// The only contexts a report carries: the system it ran on.
const KEPT_CONTEXTS = ['os', 'runtime', 'browser'];

/**
 * What every report keeps, for the server's Sentry and the browser's: the error's message and
 * stack, with home folders and secrets masked, and the system it ran on. Nothing else about the
 * request, the person, the machine's name or what led up to it.
 */
export const scrubReport = <Event extends ReportEvent>(event: Event): Event => {
  const { exception, logentry, contexts } = event;

  if (event.message) event.message = scrubText(event.message);

  if (logentry?.message) event.logentry = { message: scrubText(logentry.message) };

  for (const error of exception?.values ?? []) {
    if (error.value) error.value = scrubText(error.value);

    for (const frame of error.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = scrubFile(frame.filename);

      if (frame.abs_path) frame.abs_path = scrubFile(frame.abs_path);

      delete frame.vars;
      delete frame.pre_context;
      delete frame.context_line;
      delete frame.post_context;
    }
  }

  if (contexts)
    event.contexts = Object.fromEntries(
      Object.entries(contexts).filter(([name]) => KEPT_CONTEXTS.includes(name)),
    );

  delete event.request;
  delete event.user;
  delete event.server_name;
  delete event.breadcrumbs;
  delete event.extra;
  delete event.modules;

  return event;
};

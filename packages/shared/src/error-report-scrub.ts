import { SECRET_PATTERNS } from './secret-text';

// `userInfo: false` also makes Sentry's browser SDK disable IP/geo inference on ingest.
export const REPORT_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
  frameContextLines: 0,
};

export const MAX_MESSAGE = 200;

const FILE_TYPES =
  'ts|tsx|js|jsx|mjs|cjs|json|jsonc|md|mdx|txt|log|yml|yaml|toml|env|ini|sh|zsh|py|rb|rs|go|java|kt|swift|c|h|cpp|css|scss|html|svg|sql|sqlite|db|lock|png|jpg|jpeg|gif|webp|pdf|zip|tar|gz|pem|key|crt';

const PATH_TAIL = '[^\\s<>)\\]]';

// Uses `$1` replacement templates so the iOS app can execute the same rules from contract.json.
export const MESSAGE_RULES: readonly { pattern: RegExp; replacement: string }[] = [
  { pattern: /(^|\W)'(?:[^'\\\n]|\\.)*'/g, replacement: '$1<text>' },
  { pattern: /(^|\W)"(?:[^"\\\n]|\\.)*"/g, replacement: '$1<text>' },
  { pattern: /(^|\W)`(?:[^`\\\n]|\\.)*`/g, replacement: '$1<text>' },
  {
    pattern: new RegExp(`[A-Za-z][A-Za-z0-9+.-]*:\\/\\/${PATH_TAIL}+`, 'g'),
    replacement: '<link>',
  },
  { pattern: new RegExp(`[A-Za-z]:\\\\${PATH_TAIL}+`, 'g'), replacement: '<path>' },
  { pattern: new RegExp(`(^|[^\\w.<>/~-])\\/${PATH_TAIL}+`, 'g'), replacement: '$1<path>' },
  { pattern: new RegExp(`(^|[^\\w])~\\/?${PATH_TAIL}*`, 'g'), replacement: '$1<path>' },
  { pattern: new RegExp(`(^|[^\\w.])\\.{1,2}\\/${PATH_TAIL}+`, 'g'), replacement: '$1<path>' },
  { pattern: /[\w.@-]+(?:\/[\w.@-]+)+/g, replacement: '<path>' },
  {
    pattern: new RegExp(`[\\w-]+(?:\\.[\\w-]+)*\\.(?:${FILE_TYPES})\\b`, 'g'),
    replacement: '<file>',
  },
  ...SECRET_PATTERNS,
];

export const scrubMessage = (text: string) =>
  MESSAGE_RULES.reduce(
    (scrubbed, { pattern, replacement }) => scrubbed.replace(pattern, replacement),
    text,
  ).slice(0, MAX_MESSAGE);

const HOME_PATH =
  /(?:\/Users|\/home)\/[^\s'"`:)]+|\/root\b[^\s'"`:)]*|[A-Za-z]:\\Users\\[^\s'"`:)]+/g;

const scrubFile = (file: string) =>
  /^https?:\/\//i.test(file)
    ? (URL.parse(file)?.pathname ?? '<link>')
    : file.replace(HOME_PATH, (home) => `~/…/${home.split(/[\\/]/).at(-1)}`);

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
  transaction?: unknown;
  request?: unknown;
  user?: unknown;
  server_name?: unknown;
  breadcrumbs?: unknown;
  extra?: unknown;
  modules?: unknown;
};

const KEPT_CONTEXTS = ['os', 'runtime', 'browser', 'trace'];

export const scrubReport = <Event extends ReportEvent>(event: Event): Event => {
  const { exception, logentry, contexts } = event;

  if (event.message) event.message = scrubMessage(event.message);

  if (logentry?.message) event.logentry = { message: scrubMessage(logentry.message) };

  for (const error of exception?.values ?? []) {
    if (error.value) error.value = scrubMessage(error.value);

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

  delete event.transaction;
  delete event.request;
  delete event.user;
  delete event.server_name;
  delete event.breadcrumbs;
  delete event.extra;
  delete event.modules;

  return event;
};

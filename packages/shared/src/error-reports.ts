import * as z from 'zod/mini';

export const REPORTING_OFF_VARIABLES = ['DO_NOT_TRACK', 'DISABLE_ERROR_REPORTING'] as const;

/** What every platform's error report settings promise, and why the switch can't turn on. */
export const ERROR_REPORT_FACTS = {
  has: [
    "The error's message, with file names, paths, links, addresses, host names, emails, ticket keys, quoted text and secrets taken out",
    "The stack trace, from Visor's own code",
    "Visor's version and build",
    'Your operating system, and your browser when you use Visor on the web',
    'For each agent run, its model and provider, how long it took, whether it failed, and the name of each tool it called, except for tools from MCP servers, which are only called "mcp"',
  ],
  never: [
    'Your code, file contents, prompts or chat messages',
    'What agents were asked, what they answered, tool arguments, tool results or token counts',
    'Paths to your files and folders',
    'Your IP address or who you are',
    'Which screens you open or what you click and tap',
    'Session recordings or screenshots',
  ],
  unavailable: "This build of Visor has no Sentry address, so it can't send reports.",
  /** `{variable}` stands for the variable that's set. */
  blocked:
    '{variable} is set in the environment Visor runs in, so reports stay off. Remove it and restart Visor to turn them on.',
  canStop: 'Turn it off any time and Visor stops sending right away.',
};

export const ErrorReportsStatusSchema = z.discriminatedUnion('state', [
  z.object({ state: z.literal('unavailable') }),
  z.object({ state: z.literal('blocked'), variable: z.enum(REPORTING_OFF_VARIABLES) }),
  z.object({ state: z.literal('off') }),
  z.object({
    state: z.literal('on'),
    release: z.string(),
    environment: z.string(),
    dsn: z.object({ web: z.optional(z.string()), ios: z.optional(z.string()) }),
  }),
]);

export type ErrorReportsStatus = z.infer<typeof ErrorReportsStatusSchema>;

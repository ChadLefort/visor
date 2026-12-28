import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { PromptInput } from '@earendil-works/pi-durable';
import { arr, map, obj, opt, str, unknown } from '@earendil-works/pi-schema';
import { toolRegistration } from '@visor/shared/tools/tool-catalog';

import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { howToReach, offersCodemode } from '~/server/runtime/codemode-guidance';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { textOutput } from '~/server/tools/text-output';

import type { GwsRunner } from './gws';

const WHAT = 'Google tools';
const OUTPUT_LIMIT = 30_000;

// The services the agent works in. Leaving out `auth` and `config` keeps the login itself out of reach.
const SERVICES = new Set([
  'gmail',
  'calendar',
  'drive',
  'docs',
  'sheets',
  'slides',
  'tasks',
  'people',
  'forms',
  'keep',
  'meet',
  'workflow',
  'schema',
]);

const clipped = (output: string) =>
  output.length > OUTPUT_LIMIT
    ? `${output.slice(0, OUTPUT_LIMIT)}\n…cut at ${OUTPUT_LIMIT} characters. Narrow the request with params like maxResults or fields.`
    : output;

type GoogleToolOptions = { gws: GwsRunner };

const WITHOUT_FILES = new Set(['gmail', 'calendar', 'tasks', 'people']);

// Words that hand gws a file to read or a place to write one: its upload and output flags, and
// mail's `-a` and `--attach`, each of which can have its path glued on.
const FILE_WORD =
  /^(?:\+(?:upload|download)|--(?:upload|output|out|attach\w*|file\w*|path)(?:$|=)|-[ao])/i;

/**
 * gws runs on the host, outside the sandbox, and can read and write files there, which no check
 * made before it runs can hold it to. So a sandboxed chat keeps the tool only for what takes no
 * file: the reason it can't run these words, if it can't.
 */
const withoutFiles = (words: string[]) => {
  const [service = ''] = words;

  if (!WITHOUT_FILES.has(service)) {
    return `A sandboxed chat uses Google Workspace only for ${[...WITHOUT_FILES].join(', ')}.`;
  }

  const file = words.find((word) => FILE_WORD.test(word));

  return file
    ? `A sandboxed chat can't give Google Workspace files or have it write any: ${file}`
    : undefined;
};

const run = async (
  options: GoogleToolOptions,
  args: string[],
  cwd?: string,
  signal?: AbortSignal,
) => clipped((await options.gws(args, { cwd, signal })) || 'Done.');

const workspaceTool = (options: GoogleToolOptions) =>
  defineTool({
    ...toolRegistration('google_workspace'),
    description: [
      "Run a Google Workspace CLI (gws) command as your own Google account: its email (Gmail), Calendar, Drive, Docs, Sheets and Tasks. Give the words after `gws` as `args`; pass request parameters as `params` and a request body as `json`, and they're sent as gws's --params and --json. API answers are JSON.",
      'Helpers: gmail +triage --format json (unread mail: id, from, subject, date; --query finds other mail), +read --id --headers (one mail as text), +send --to --subject --body, +reply --message-id --body, +forward --message-id --to; calendar +agenda, +insert --summary --start --end; drive +upload. Anything else uses the API names, like `drive files list` with params {"q": "…"}; `schema drive.files.list` shows a method’s fields.',
      'Sending mail or changing files acts for real; say what you sent or changed.',
    ].join(' '),
    parameters: obj({
      args: arr(str({ minLength: 1, maxLength: 4000 }), {
        minItems: 1,
        maxItems: 40,
      }),
      params: opt(map(unknown())),
      json: opt(unknown()),
    }),
    execute: async (args, api, context) => {
      await requirePersonal(api, api.conversationId, WHAT, context);

      const refused = (await sandboxedConversation(api, context)) && withoutFiles(args.args);

      if (refused) throw new Error(refused);

      const [service] = args.args;

      if (!service || !SERVICES.has(service)) {
        throw new Error(`Start with a service: ${[...SERVICES].join(', ')}.`);
      }

      return textOutput(
        await run(
          options,
          [
            ...args.args,
            ...(args.params ? ['--params', JSON.stringify(args.params)] : []),
            ...(args.json === undefined ? [] : ['--json', JSON.stringify(args.json)]),
          ],
          api.env?.cwd,
          context.abortSignal,
        ),
      );
    },
  });

const FIRST_CALL =
  "To read mail, start with one script: text(await api('google_workspace')); return tools.google_workspace({ args: ['gmail', '+triage', '--format', 'json'] });";

const google = (input: PromptInput) =>
  [
    `You have your own Google account, with its own Gmail inbox, calendar and Drive. Use google_workspace, ${howToReach(input)}, to read and send its email, keep its calendar and work with its files.`,
    "It's yours, not the owner's: sign up for things and receive their emails there, and send mail from it when asked.",
    ...(offersCodemode(input) ? [FIRST_CALL] : []),
  ].join(' ');

export const createGoogleExtension = (
  options: GoogleToolOptions & { configured: () => Promise<boolean> },
) =>
  defineExtension({
    name: 'durable.google',
    sections: [
      personalSection('google', async (input) =>
        (await options.configured()) ? google(input) : undefined,
      ),
    ],
    tools: [workspaceTool(options)],
  });

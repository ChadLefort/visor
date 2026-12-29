import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { Agent } from '@earendil-works/pi-durable';
import { createToolSearchTool } from '@earendil-works/pi-durable/tool-search';
import { offeredByVisor, TOOL_NAMES, toolInfo, toolKind } from '@visor/shared/tools/tool-catalog';
import type { ToolName } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { isPersonalConversation } from '~/server/chats/capabilities';
import { fitsConversation } from '~/server/chats/scope';

const SearchDetailsSchema = z.object({ loaded: z.array(z.unknown()) });

const matchesOf = (details: unknown) =>
  (SearchDetailsSchema.safeParse(details).data?.loaded ?? [])
    .filter((name): name is string => typeof name === 'string' && !offeredByVisor(name))
    .filter((name, at) => at === 0 || !toolInfo(name)?.connectedTab);

const wordsIn = (text: string) =>
  (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((word) => word.replace(/s$/, ''));

// oxlint-disable-next-line visor/comments -- how Pi ranks tools
// Pi's ranking also returns every tool that shares one word with the query. Once a query names a
// tool, those only fill the context.
const narrowed = (query: string, ranked: readonly string[]) => {
  const said = new Set(wordsIn(query));
  const named = ranked.filter((name) => wordsIn(name).every((word) => said.has(word)));

  return named.length
    ? ranked.filter((name, at) => at === 0 || named.includes(name) || toolKind(name) === 'mcp')
    : ranked;
};

const firstSentence = (description: string) =>
  description.trim().split(/\r?\n|(?<=[.!?])\s/)[0] ?? '';

const notFound = (offered: readonly string[]) =>
  [
    'No matching tools found.',
    ...(offered.includes(TOOL_NAMES.bash)
      ? [
          `GitHub has no tools here: run \`gh\` commands with bash${offered.includes(TOOL_NAMES.codemode) ? ', or a codemode script when several are needed' : ''}.`,
        ]
      : []),
    ...(offered.includes(TOOL_NAMES.prepare_workspace)
      ? [
          'A workspace’s services, containers and dev servers start with prepare_workspace, and its result says how to manage them.',
        ]
      : []),
    ...(offered.includes(TOOL_NAMES.codemode)
      ? ['Script-only MCP tools are found inside `codemode` with `api()`.']
      : []),
  ].join(' ');

export type ToolLogins = Partial<
  Record<ToolName, (provider: string | undefined) => boolean | Promise<boolean>>
>;

const withoutLogin = async (
  names: readonly string[],
  logins: ToolLogins,
  provider: string | undefined,
) => {
  const gates = new Map(Object.entries(logins));

  const missing = await Promise.all(
    names.map(async (name) => (await gates.get(name)?.(provider)) === false),
  );

  return names.filter((_name, at) => missing[at]);
};

const unusable = (names: readonly string[]) =>
  `Not loaded: ${names.join(' and ')}. This chat's model or the owner's sign-ins don't allow it, so tell them if they asked for it.`;

const answer = (loaded: readonly string[], agent: Agent, blocked: readonly string[]) => {
  if (!loaded.length) {
    return blocked.length ? unusable(blocked) : notFound(agent.tools.map((tool) => tool.name));
  }

  const lines = loaded.map((name) => {
    const description = agent.deferred.find((tool) => tool.name === name)?.description ?? '';

    return `- ${name}: ${firstSentence(description)}`;
  });

  return [
    loaded.length === 1
      ? 'Loaded 1 tool. Call it from your next response:'
      : `Loaded ${loaded.length} tools. Call them from your next response:`,
    ...lines,
    ...(blocked.length ? [unusable(blocked)] : []),
  ].join('\n');
};

// oxlint-disable-next-line visor/comments -- asked for one of these in a project chat, Claude set up its own scheduled job on the Mac
const ELSEWHERE =
  "Crons, todos, the calendar, the owner's home, your Google account and mail, the vault, voice notes and searching other chats need a chat without a project. When the owner wants one of those, say so instead of looking for another way, such as a scheduled job or a tool on their computer.";

const DESCRIPTION =
  "Finds tools you haven't been given yet, by the words in their names and descriptions, and loads the ones that match for your next call. Kept here until needed: councils (several reviewers on one request), reading, searching and moving Jira tickets, moving a ticket to another project or workflow, runs and commands on other machines, browsers and the owner's own Chrome tab, claude.ai pages, images, crons, todos, the calendar, the home, Google mail, the vault, scripts, spoken notes, past chats, and MCP tools the codemode section doesn't list. When the owner names one of these, or something you don't recognize, search here before looking through files or trying the shell.";

const search = createToolSearchTool();

const toolSearchTool = (logins: ToolLogins) =>
  defineTool({
    ...search,
    description: DESCRIPTION,
    async execute(args, api, context) {
      const ranked = await search.execute(args, api, context);
      const agent = await api.agent(context);

      // oxlint-disable-next-line visor/comments
      // A stored tool list can name tools Visor no longer has, so scope comes from the conversation itself.
      const personal = await isPersonalConversation(api, api.conversationId, context);

      const matches = narrowed(
        args.query,
        matchesOf(ranked.details).filter((name) => fitsConversation(name, personal)),
      );

      const blocked = await withoutLogin(matches, logins, agent.model?.provider);
      const loaded = matches.filter((name) => !blocked.includes(name));

      return {
        output: [
          {
            type: 'text',
            text: [answer(loaded, agent, blocked), ...(personal ? [] : [ELSEWHERE])].join('\n\n'),
          },
        ],
        details: { loaded },
        ...(loaded.length ? { control: { addTools: loaded } } : {}),
      };
    },
  });

export const createToolSearchExtension = (logins: ToolLogins) =>
  defineExtension({ name: 'tool-search', tools: [toolSearchTool(logins)] });

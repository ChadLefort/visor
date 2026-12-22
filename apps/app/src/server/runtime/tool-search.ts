import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { Agent } from '@earendil-works/pi-durable';
import { createToolSearchTool } from '@earendil-works/pi-durable/tool-search';
import { offeredByVisor, TOOL_NAMES, toolInfo } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import { isPersonalConversation } from '~/server/chats/capabilities';
import { fitsConversation } from '~/server/chats/scope';

const SearchDetailsSchema = z.object({ loaded: z.array(z.unknown()) });

// Visor's own deferred tools wait for the moment they apply, so a search never brings one early.
const matchesOf = (details: unknown) =>
  (SearchDetailsSchema.safeParse(details).data?.loaded ?? [])
    .filter((name): name is string => typeof name === 'string' && !offeredByVisor(name))
    .filter((name, at) => at === 0 || !toolInfo(name)?.connectedTab);

// Searches that found nothing were mostly for what lives in the shell or the workspace.
const notFound = (offered: readonly string[]) =>
  [
    'No matching tools found.',
    ...(offered.includes(TOOL_NAMES.bash)
      ? [
          `Jira and GitHub have no tools here: run the \`jira\` and \`gh\` commands with bash${offered.includes(TOOL_NAMES.codemode) ? ', or a codemode script when several are needed' : ''}.`,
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

const answer = (loaded: readonly string[], agent: Agent) => {
  if (!loaded.length) return notFound(agent.tools.map((tool) => tool.name));

  const lines = loaded.map((name) => {
    const description = agent.deferred.find((tool) => tool.name === name)?.description ?? '';

    return `- ${name}: ${description.trim().split(/\r?\n/)[0]}`;
  });

  return [
    `Loaded ${loaded.length} tool${loaded.length === 1 ? '' : 's'}. Call them from your next response:`,
    ...lines,
  ].join('\n');
};

// oxlint-disable-next-line visor/comments -- asked for one of these in a project chat, Claude set up its own scheduled job on the Mac
const ELSEWHERE =
  'Crons, todos, the calendar and searching other chats need a chat without a project. When the owner wants one of those, say so instead of building your own, such as a scheduled job on their computer.';

const search = createToolSearchTool();

const toolSearchTool = defineTool({
  ...search,
  async execute(args, api, context) {
    const ranked = await search.execute(args, api, context);
    const agent = await api.agent(context);

    // oxlint-disable-next-line visor/comments
    // A stored tool list can name tools Visor no longer has, so scope comes from the conversation itself.
    const personal = await isPersonalConversation(api, api.conversationId, context);
    const loaded = matchesOf(ranked.details).filter((name) => fitsConversation(name, personal));

    return {
      output: [
        {
          type: 'text',
          text: [answer(loaded, agent), ...(personal ? [] : [ELSEWHERE])].join('\n\n'),
        },
      ],
      details: { loaded },
      ...(loaded.length ? { control: { addTools: loaded } } : {}),
    };
  },
});

export const toolSearchExtension = defineExtension({
  name: 'tool-search',
  tools: [toolSearchTool],
});

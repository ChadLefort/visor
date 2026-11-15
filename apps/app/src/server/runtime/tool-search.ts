import { type Agent, defineExtension, defineTool } from '@earendil-works/pi-durable';
import { createToolSearchTool } from '@earendil-works/pi-durable/tool-search';
import { offeredByVisor, TOOL_NAMES } from '@visor/shared/tool-catalog';

type Family = (name: string) => boolean;

// Tools that only work together load together, so one search never leaves out half of them.
const FAMILIES: readonly Family[] = [
  (name) => name.startsWith('screen_'),
  // Signing in with the vault fills a page's field, so it comes with the vault's own tools too.
  (name) => name.startsWith('vault_') || name === 'screen_fill_login',
  (name) => name.startsWith('cron_'),
  (name) => name.startsWith('connected_tab_'),
];

/**
 * What a search loads, from its ranked matches and the tools still to load: a family whose tools
 * matched twice, or that matched every tool it has left, loads whole; a family's single stray match
 * stays out, so a screen search doesn't bring the connected-tab tools, and the other way round.
 */
export const withFamilies = (matches: readonly string[], deferred: readonly string[]) => {
  const loading = FAMILIES.filter((family) => {
    const hits = matches.filter(family).length;

    return hits >= 2 || (hits === 1 && deferred.filter(family).length === 1);
  });

  const loaded = new Set(
    matches.flatMap((name) => {
      const families = loading.filter((family) => family(name));

      if (families.length)
        return deferred.filter((member) => families.some((family) => family(member)));

      return FAMILIES.some((family) => family(name)) ? [] : [name];
    }),
  );

  // Strays only: the best of them still answers the search.
  return loaded.size || !matches[0] ? [...loaded] : [matches[0]];
};

// Visor's own deferred tools wait for the moment they apply, so a search never brings one early.
const matchesOf = (details: unknown) =>
  details && typeof details === 'object' && 'loaded' in details && Array.isArray(details.loaded)
    ? details.loaded.filter(
        (name): name is string => typeof name === 'string' && !offeredByVisor(name),
      )
    : [];

// Searches that found nothing were mostly for what lives in the shell or the workspace.
const notFound = (offered: readonly string[]) =>
  [
    'No matching tools found.',
    ...(offered.includes(TOOL_NAMES.bash)
      ? ['Jira and GitHub have no tools here: run the `jira` and `gh` commands with bash.']
      : []),
    ...(offered.includes(TOOL_NAMES.prepare_workspace)
      ? [
          'A workspace’s services, containers and dev servers start with prepare_workspace, and its result says how to manage them.',
        ]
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

const search = createToolSearchTool();

// Pi Durable's search ranks the matches; Visor adds their families and says what is now loaded.
export const toolSearchTool = defineTool({
  ...search,
  async execute(args, api, context) {
    const ranked = await search.execute(args, api, context);
    const agent = await api.agent(context);

    const loaded = withFamilies(
      matchesOf(ranked.details),
      agent.deferred.map((tool) => tool.name),
    );

    return {
      output: [{ type: 'text', text: answer(loaded, agent) }],
      details: { loaded },
      ...(loaded.length ? { control: { addTools: loaded } } : {}),
    };
  },
});

export const toolSearchExtension = defineExtension({
  name: 'tool-search',
  tools: [toolSearchTool],
});

import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import type { McpTool } from '../agent-mcp';
import automation from './automation/SKILL.md' with { type: 'text' };
import screens from './screens/SKILL.md' with { type: 'text' };

const importMcpSkills = () => import('@modelcontextprotocol/server/ext/skills');

const MIME_TYPE = 'text/markdown';

const SKILLS: { path: string; text: string; tools: readonly string[] }[] = [
  { path: 'screens', text: screens, tools: [TOOL_NAMES.screen, TOOL_NAMES.connected_tab] },
  {
    path: 'automation',
    text: automation,
    tools: [TOOL_NAMES.hand_off, TOOL_NAMES.cron, TOOL_NAMES.run_script],
  },
];

type Offered = readonly Pick<McpTool, 'name' | 'annotations'>[];

export const loadToolSkills = async () => {
  const { skillEntry, SkillsExtension } = await importMcpSkills();

  const skills = await Promise.all(
    SKILLS.map(async ({ path, text, tools }) => ({
      text,
      tools,
      entry: await skillEntry(path, { 'SKILL.md': text }),
    })),
  );

  return (offered: Offered) => {
    const served = skills.filter(({ tools }) =>
      offered.some(({ name, annotations }) => tools.includes(name) && !annotations.readOnlyHint),
    );

    if (!served.length) return undefined;

    const at = (uri: string) => served.find(({ entry }) => entry.uri === uri);

    return {
      uris: served.map(({ entry }) => entry.uri),
      extension: new SkillsExtension({
        cacheHint: { ttlMs: 60_000, cacheScope: 'private' },
        source: {
          list: async () => ({ skills: served.map(({ entry }) => entry) }),
          get: async (uri) => at(uri)?.entry,
          read: async (uri) => {
            const text = at(uri)?.text;

            return text === undefined ? undefined : { text, mimeType: MIME_TYPE };
          },
          listResources: async () =>
            served.map(({ entry: { uri, frontmatter } }) => ({
              uri,
              name: frontmatter.name,
              description: frontmatter.description,
              mimeType: MIME_TYPE,
            })),
        },
      }),
    };
  };
};

export type ToolSkills = Awaited<ReturnType<typeof loadToolSkills>>;

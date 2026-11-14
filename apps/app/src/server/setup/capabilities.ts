import type { Extension } from '@earendil-works/pi-durable';
import type { Capabilities } from '@visor/shared/capabilities';

import { type McpServers } from '@/server/mcp/servers';
import { toolCatalog } from '@/server/runtime/tool-settings';
import { type ReadSettings } from '@/server/settings/repository';
import { readSkills, skillInfo } from '@/server/skills/catalog';

// What Settings can turn on and off: every tool, the skills folder and which web keys exist.
export const createCapabilitiesReader =
  ({
    tools,
    readSettings,
  }: {
    tools: { extensions: readonly Extension[]; mcp: Pick<McpServers, 'info'> };
    readSettings: ReadSettings;
  }) =>
  async (): Promise<Capabilities> => ({
    tools: toolCatalog(tools.extensions),
    mcpServers: tools.mcp.info(),
    skills: readSkills((await readSettings()).skillsRoot).map(skillInfo),
    webKeys: {
      brave: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()),
      firecrawl: Boolean(process.env.FIRECRAWL_API_KEY?.trim()),
    },
  });

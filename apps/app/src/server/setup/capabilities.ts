import type { Extension } from '@earendil-works/pi-durable';
import type { Capabilities } from '@visor/shared/tools/capabilities';

import type { McpServers } from '~/server/mcp/servers';
import { runningBundle } from '~/server/runtime/app-bundle';
import type { AppBundle } from '~/server/runtime/app-bundle';
import { toolCatalog } from '~/server/runtime/tool-settings';
import type { ReadSettings } from '~/server/settings/repository';
import { readSkills, skillInfo } from '~/server/skills/catalog';

// oxlint-disable-next-line visor/comments
// What Settings can turn on and off: every tool, the skills directory and which web keys exist. A
// skill is bundled when the app carries one by its name, as setup sees it; a checkout carries none.
export const createCapabilitiesReader =
  (
    {
      tools,
      readSettings,
    }: {
      tools: { extensions: readonly Extension[]; mcp: Pick<McpServers, 'info'> };
      readSettings: ReadSettings;
    },
    bundle: AppBundle = runningBundle(),
  ) =>
  async (): Promise<Capabilities> => {
    const bundled = new Set(bundle.skills ? readSkills(bundle.skills).map(({ name }) => name) : []);

    return {
      tools: toolCatalog(tools.extensions),
      mcpServers: tools.mcp.info(),
      skills: readSkills((await readSettings()).skillsRoot).map((skill) =>
        skillInfo(skill, bundled.has(skill.name)),
      ),
      webKeys: {
        brave: Boolean(process.env.BRAVE_SEARCH_API_KEY?.trim()),
        firecrawl: Boolean(process.env.FIRECRAWL_API_KEY?.trim()),
      },
    };
  };

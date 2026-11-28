import { useSearch } from '@tanstack/react-router';

/** The three parts of Tools, skills and MCP, one shown at a time. */
export type ToolTab = 'tools' | 'skills' | 'mcp';

// The part each setting a search finds sits in.
const SETTING_TABS = new Map<string, ToolTab>([
  ['webSearchProvider', 'tools'],
  ['webFetchProvider', 'tools'],
  ['disabledTools', 'tools'],
  ['disabledSkills', 'skills'],
  ['skillsRoot', 'skills'],
  ['disabledMcpServers', 'mcp'],
  ['mcp.clients', 'mcp'],
]);

/** The part the address names, or the one holding the setting a search opened, else Tools. */
export const useToolTab = (): ToolTab => {
  const part = useSearch({ strict: false, select: (search) => search.part });
  const setting = useSearch({ strict: false, select: (search) => search.setting });

  return (setting && SETTING_TABS.get(setting)) || part || 'tools';
};

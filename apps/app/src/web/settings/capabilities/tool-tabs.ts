import { useSearch } from '@tanstack/react-router';

export type ToolTab = 'tools' | 'skills' | 'mcp';

const SETTING_TABS = new Map<string, ToolTab>([
  ['webSearchProvider', 'tools'],
  ['webFetchProvider', 'tools'],
  ['disabledTools', 'tools'],
  ['disabledSkills', 'skills'],
  ['skillsRoot', 'skills'],
  ['disabledMcpServers', 'mcp'],
  ['mcp.clients', 'mcp'],
]);

export const useToolTab = (): ToolTab => {
  const part = useSearch({ strict: false, select: (search) => search.part });
  const setting = useSearch({ strict: false, select: (search) => search.setting });

  return (setting && SETTING_TABS.get(setting)) || part || 'tools';
};

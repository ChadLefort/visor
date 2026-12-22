import { API_PATHS } from '@visor/shared/api/api-paths';
import { sidebarLayout, viewById, viewShown } from '@visor/shared/navigation/views';
import type { ViewId } from '@visor/shared/navigation/views';
import * as z from 'zod/mini';

import { useDashboardPart } from './live';
import { useRead } from './useRead';

const ToolsSchema = z.object({ gh: z.optional(z.boolean()) });

export const useViewShown = () => {
  const part = useDashboardPart(({ sidebar, jira }) => ({ sidebar, jira: jira.panel }));
  const tools = useRead({ path: API_PATHS.tools, schema: ToolsSchema });
  const { off } = sidebarLayout(part?.sidebar);

  return (id: ViewId) =>
    viewShown(viewById(id), { off, gh: tools?.gh !== false, jira: part?.jira !== false });
};

import { API_PATHS } from '@visor/shared/api/api-paths';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const ToolsSchema = z.object({ vm: z.boolean() });

export const useVmsInstalled = () => useRead({ path: API_PATHS.tools, schema: ToolsSchema })?.vm;

export const useVms = () => {
  const installed = useVmsInstalled();

  return useRead({
    path: API_PATHS.vms,
    schema: VmResults.list,
    wanted: installed === true,
  });
};

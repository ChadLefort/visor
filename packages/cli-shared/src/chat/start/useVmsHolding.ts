import { API_PATHS } from '@visor/shared/api/api-paths';
import { vmsHolding } from '@visor/shared/vms/runs-in';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const ToolsSchema = z.object({ vm: z.boolean() });

export const useVmsHolding = (folder: string | undefined) => {
  const tools = useRead({ path: API_PATHS.tools, schema: ToolsSchema });

  const vms = useRead({
    path: API_PATHS.vms,
    schema: VmResults.list,
    wanted: tools?.vm === true && folder !== undefined,
  });

  return {
    known: tools?.vm === false ? [] : vms?.map((each) => each.folder),
    holding: vmsHolding(vms ?? [], folder).map((held) => held.folder),
  };
};

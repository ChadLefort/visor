import { API_PATHS } from '@visor/shared/api/api-paths';
import { usualRunsIn, vmsHolding } from '@visor/shared/vms/runs-in';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import * as z from 'zod/mini';

import { useProjects } from '../backend/live';
import { useRead } from '../backend/useRead';
import { useChat } from '../screen/store';
import type { Where } from './setup';

const ToolsSchema = z.object({ vm: z.boolean() });

export const useRunsIn = (where: Where) => {
  const projects = useProjects();
  const picked = useChat(({ setup }) => setup.vm);
  const changeSetup = useChat((state) => state.changeSetup);
  const { folder, vm: usual } = usualRunsIn({ ...where, projects });
  const tools = useRead({ path: API_PATHS.tools, schema: ToolsSchema });

  const vms = useRead({
    path: API_PATHS.vms,
    schema: VmResults.list,
    wanted: tools?.vm === true && folder !== undefined,
  });

  const vm = picked === undefined ? usual : picked;
  const known = tools?.vm === false ? [] : vms?.map((each) => each.folder);
  const holding = vmsHolding(vms ?? [], folder).map((held) => held.folder);

  return {
    vm,
    known,
    choices: vm || holding.length ? [null, ...holding] : [],
    pick: (next: string | null) => changeSetup((setup) => ({ ...setup, where, vm: next })),
  };
};

import { usualRunsIn, vmsHolding } from '@visor/shared/vms/runs-in';
import { VmResults } from '@visor/shared/vms/vm-protocol';
import { useState } from 'react';
import * as z from 'zod/mini';

import { useProjects } from '../backend/live';
import { useRead } from '../backend/useRead';
import type { Where } from './where';

const ToolsSchema = z.object({ vm: z.boolean() });

export const useRunsIn = (where: Where) => {
  const projects = useProjects();
  const [picked, setPicked] = useState<string | null>();
  const { folder, vm: usual } = usualRunsIn({ ...where, projects });
  const tools = useRead({ name: 'tools', path: '/api/tools', schema: ToolsSchema, wanted: true });

  const vms = useRead({
    name: 'vms',
    path: '/api/vms',
    schema: VmResults.list,
    wanted: tools?.vm === true && folder !== undefined,
  });

  const vm = picked === undefined ? usual : picked;
  const holding = vmsHolding(vms ?? [], folder).map((held) => held.folder);

  return {
    vm,
    picked,
    choices: vm || holding.length ? [null, ...holding] : [],
    pick: (next: string | null) => setPicked(next),
    reset: () => setPicked(undefined),
  };
};

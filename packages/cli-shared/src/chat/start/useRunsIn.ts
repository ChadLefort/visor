import { usualRunsIn } from '@visor/shared/vms/runs-in';

import { useProjects } from '../backend/live';
import { useChat } from '../screen/store';
import type { Where } from './setup';
import { useVmsHolding } from './useVmsHolding';

export const useRunsIn = (where: Where) => {
  const projects = useProjects();
  const picked = useChat(({ setup }) => setup.vm);
  const changeSetup = useChat((state) => state.changeSetup);
  const { folder, vm: usual } = usualRunsIn({ ...where, projects });
  const { known, holding } = useVmsHolding(folder);
  const vm = picked === undefined ? usual : picked;

  return {
    vm,
    known,
    choices: vm || holding.length ? [null, ...holding] : [],
    pick: (next: string | null) => changeSetup((setup) => ({ ...setup, where, vm: next })),
  };
};

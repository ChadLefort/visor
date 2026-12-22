import { newChatRunsIn } from '@visor/shared/vms/runs-in';

import { useProjects } from '../backend/live';
import type { Where } from '../drafts/setup';
import { useVms } from '../facts/vms';
import { useChat } from '../screen/store';

export const useRunsIn = (where: Where) => {
  const projects = useProjects();
  const picked = useChat(({ setup }) => setup.vm);
  const changeSetup = useChat((state) => state.changeSetup);
  const { missing, vms } = useVms();
  const runsIn = newChatRunsIn({ ...where, projects, vms, picked });

  return {
    ...runsIn,
    gone: missing && runsIn.vm ? runsIn.vm : undefined,
    pick: (next: string | null) => changeSetup((setup) => ({ ...setup, where, vm: next })),
  };
};

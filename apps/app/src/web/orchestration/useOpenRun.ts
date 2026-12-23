import { machineOf } from '@visor/shared/link/vm-address';
import { conversationPage } from '@visor/shared/navigation/web-shell';
import type { Run } from '@visor/shared/workflow/orchestration';

import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { useIsLinked } from '~/web/settings/instances/link-hooks';

type Opened = Pick<Run, 'key' | 'instance'>;

export const useOpenRun = () => {
  const [, select] = useSelectedTicket();
  const elsewhere = useOpenOnInstance();
  const linked = useIsLinked();

  const canOpen = ({ instance }: Opened) => {
    const machine = instance && machineOf(instance.url);

    return !machine || linked(machine);
  };

  const open = ({ key, instance }: Opened) => {
    const machine = instance && machineOf(instance.url);

    if (!instance || !machine) {
      select(instance?.key ?? key);

      return;
    }

    if (!linked(machine)) return;

    // Runs started before instances named their page fall back to the staged route.
    const path = instance.path ?? (instance.key && conversationPage('work', instance.key));

    if (path) {
      void elsewhere.open(instance.name, () => switchInstance(machine, path, instance.name));
    }
  };

  return { open, canOpen, opening: elsewhere.opening, unanswered: elsewhere.unanswered };
};

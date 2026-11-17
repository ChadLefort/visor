import type { Run } from '@visor/shared/orchestration';

import { switchInstance } from '@/web/instances/useInstances';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { useSelectedTicket } from '@/web/router/workspace-state';

/**
 * Opens a run: here, or at its page on the instance it runs on once it has one there.
 * `unanswered` names an instance that didn't answer, for `InstanceUnanswered`.
 */
export const useOpenRun = () => {
  const [, select] = useSelectedTicket();
  const elsewhere = useOpenOnInstance();

  const open = ({ key, instance }: Pick<Run, 'key' | 'instance'>) => {
    if (!instance) {
      select(key);

      return;
    }

    // Runs started before instances named their page fall back to the staged route.
    const path =
      instance.path ?? (instance.key && `/development/${encodeURIComponent(instance.key)}`);

    if (path)
      void elsewhere.open(instance.name, () => switchInstance(instance.url, path, instance.name));
  };

  return { open, opening: elsewhere.opening, unanswered: elsewhere.unanswered };
};

import type { Run } from '@visor/shared/orchestration';

import { useOpenConversation } from '@/web/instances/useOpenOnInstance';

/**
 * Opens a run: here, or at its page on the instance it runs on once it has one there.
 * `unanswered` names an instance that didn't answer, for `InstanceUnanswered`.
 */
export const useOpenRun = () => {
  const opener = useOpenConversation();

  const open = ({ key, instance }: Pick<Run, 'key' | 'instance'>) => {
    if (!instance) {
      opener.open(key);

      return;
    }

    // Runs started before instances named their page fall back to the staged route.
    const path =
      instance.path ?? (instance.key && `/development/${encodeURIComponent(instance.key)}`);

    if (path) opener.open({ instance, path });
  };

  return { ...opener, open };
};

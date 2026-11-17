import type { Run } from '@visor/shared/orchestration';

import { switchInstance } from '@/web/instances/useInstances';
import { useOpenOnInstance } from '@/web/instances/useOpenOnInstance';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { useIsLinked } from '@/web/settings/instances/link-hooks';

type Opened = Pick<Run, 'key' | 'instance'>;

/**
 * Opens a run: here, or at its page on the instance it runs on once it has one there, which has to
 * be a member of this instance's link. `unanswered` names an instance that didn't answer, for
 * `InstanceUnanswered`.
 */
export const useOpenRun = () => {
  const [, select] = useSelectedTicket();
  const elsewhere = useOpenOnInstance();
  const linked = useIsLinked();
  const canOpen = ({ instance }: Opened) => !instance || linked(instance.url);

  const open = ({ key, instance }: Opened) => {
    if (!instance) {
      select(key);

      return;
    }

    if (!linked(instance.url)) return;

    // Runs started before instances named their page fall back to the staged route.
    const path =
      instance.path ?? (instance.key && `/development/${encodeURIComponent(instance.key)}`);

    if (path)
      void elsewhere.open(instance.name, () => switchInstance(instance.url, path, instance.name));
  };

  return { open, canOpen, opening: elsewhere.opening, unanswered: elsewhere.unanswered };
};

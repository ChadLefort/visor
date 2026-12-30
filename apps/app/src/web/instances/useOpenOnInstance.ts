import type { RemotePlace } from '@visor/shared/needs-you/remote-place';
import { useState } from 'react';

import { switchInstance } from './useInstances';

export const useOpenOnInstance = () => {
  const [opening, setOpening] = useState(false);
  const [unanswered, setUnanswered] = useState<string>();

  const open = async ({ instance, page }: RemotePlace, otherwise?: () => void) => {
    setOpening(true);
    setUnanswered(undefined);

    const answered = await switchInstance(instance.url, page, instance.name).catch(() => false);

    setOpening(false);

    if (answered) return;

    setUnanswered(instance.name);
    otherwise?.();
  };

  return { opening, unanswered, open };
};

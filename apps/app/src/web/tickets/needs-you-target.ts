import { useNavigate } from '@tanstack/react-router';
import { needHref, needPage } from '@visor/shared/needs-you/needs-you';
import type { NeedsYouItem, NeedsYouTarget } from '@visor/shared/needs-you/needs-you';

import { switchInstance } from '~/web/instances/useInstances';
import { useOpenOnInstance } from '~/web/instances/useOpenOnInstance';

export const useOpenTarget = (onNavigate?: () => void) => {
  const navigate = useNavigate();

  return (target: NeedsYouTarget) => {
    void navigate({ href: needHref(target) });
    onNavigate?.();
  };
};

export const useOpenNeed = (onNavigate?: () => void) => {
  const openTarget = useOpenTarget(onNavigate);
  const there = useOpenOnInstance();

  const open = ({ target, instance }: NeedsYouItem) => {
    if (!instance) return openTarget(target);

    void there.open(instance.name, () =>
      switchInstance(instance.url, needPage(target), instance.name),
    );
  };

  return { open, opening: there.opening, unanswered: there.unanswered };
};

import { useState } from 'react';

import { useSelectedTicket } from '@/web/router/workspace-state';

import { switchInstance } from './useInstances';

/** A page on another linked instance, like a conversation there. */
export type InstancePage = { instance: { url: string; name: string }; path: string };

/**
 * Opens a page on another linked instance, and keeps the name of one that didn't answer, so the
 * place it was opened from can say so with `InstanceUnanswered`. `otherwise` runs when it didn't,
 * like opening this instance's own side of it instead.
 */
export const useOpenOnInstance = () => {
  const [opening, setOpening] = useState(false);
  const [unanswered, setUnanswered] = useState<string>();

  const open = async ({ instance, path }: InstancePage, otherwise?: () => void) => {
    setOpening(true);
    setUnanswered(undefined);

    const answered = await switchInstance(instance.url, path, instance.name).catch(() => false);

    setOpening(false);

    if (answered) return;

    setUnanswered(instance.name);
    otherwise?.();
  };

  return { opening, unanswered, open };
};

/** Opens a conversation by its key here, or at its page on another linked instance. */
export const useOpenConversation = () => {
  const [, select] = useSelectedTicket();
  const elsewhere = useOpenOnInstance();

  const open = (place: string | InstancePage) => {
    if (typeof place === 'string') select(place);
    else void elsewhere.open(place);
  };

  return { ...elsewhere, open };
};

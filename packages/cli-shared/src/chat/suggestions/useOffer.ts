import { useRun } from '@visor/cli-shared/hooks/useRun';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import { useState } from 'react';

import type { ConversationActions } from '../backend/actions';

export type Offer = NonNullable<ReturnType<typeof useOffer>>;

export const useOffer = (
  { messages, ticket }: ConversationSnapshot,
  actions: ConversationActions,
  draft: string,
) => {
  const run = useRun();
  const [dismissed, setDismissed] = useState<string>();
  const offer = suggestedReplies(messages, ticket.dismissedReplies);

  if (!offer || offer.id === dismissed) return undefined;

  if (draft.trim() && !offer.replies.includes(draft)) return undefined;

  return {
    ...offer,
    dismiss: () => {
      setDismissed(offer.id);

      run(
        () => actions.dismissReplies(offer.id),
        () => setDismissed(undefined),
      );
    },
  };
};

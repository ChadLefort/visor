import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Message } from '@visor/shared/chats/transcript';
import { suggestedReplies } from '@visor/shared/composer/suggested-replies';
import type { SuggestedReplies as Suggestions } from '@visor/shared/composer/suggested-replies';
import { call } from '@visor/ui/api';
import { IconButton } from '@visor/ui/controls/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Reply, X } from 'lucide-react';
import type * as React from 'react';
import { useId, useState } from 'react';
import { Button, Toolbar } from 'react-aria-components';

import { conversation, keyed } from '~/web/data/conversations';
import { snapshotKey } from '~/web/data/query-keys';
import { isStale, showInSnapshot } from '~/web/data/snapshots';

import type { useComposerDraft } from './composer/useComposerDraft';
import './assets/suggested-replies.css';

type Draft = ReturnType<typeof useComposerDraft>;

const useDismissReplies = (key: string) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (offer: string) =>
      call(conversation.replies.dismiss.$post({ ...keyed(key), json: { offer } })),
    onSuccess: (ticket) => showInSnapshot(client, key, { ticket }),
    onError: (error) => {
      if (isStale(error)) void client.invalidateQueries({ queryKey: snapshotKey(key) });
    },
  });
};

type ReplyChipsProps = { ticketKey: string; suggestions: Suggestions; draft: Draft };

const ReplyChips: React.FC<ReplyChipsProps> = ({
  ticketKey,
  suggestions,
  draft: { send, authenticated },
}) => {
  // One id for the set, so a retried pick is delivered once.
  const [requestId] = useState(() => crypto.randomUUID());
  const dismiss = useDismissReplies(ticketKey);
  const heading = useId();

  if (
    !authenticated ||
    (dismiss.variables === suggestions.id && !dismiss.isError) ||
    (send.variables?.requestId === requestId && !send.isError)
  ) {
    return null;
  }

  // The question is read as their description, as their name says what they are.
  // The dismiss button sits outside the toolbar, so the arrow keys and Shift+Tab from the composer
  // land on the replies, and before it, so it's drawn in the card's corner.
  return (
    <div className="suggested-replies-frame">
      <IconButton
        label="Dismiss suggested replies"
        className="suggested-replies-dismiss"
        onPress={() => dismiss.mutate(suggestions.id)}
      >
        <X size={14} aria-hidden="true" />
      </IconButton>
      <Toolbar
        className="suggested-replies"
        aria-label="Suggested replies"
        aria-describedby={heading}
        {...{ [VIM.pane]: true }}
      >
        <div className="suggested-replies-heading">
          <Reply size={16} aria-hidden="true" />
          <h3 id={heading}>{suggestions.question ?? 'Suggested replies'}</h3>
        </div>
        <div className="suggested-replies-row">
          {suggestions.replies.map((reply) => (
            <Button
              key={reply}
              className="suggested-reply"
              onPress={() => send.mutate({ content: reply, requestId, images: [] })}
            >
              {reply}
            </Button>
          ))}
        </div>
      </Toolbar>
    </div>
  );
};

type SuggestedRepliesProps = {
  activity: Message[];
  ticket: Pick<Ticket, 'key' | 'status' | 'dismissedReplies'>;
  asking: boolean;
  draft: Draft;
};

export const SuggestedReplies: React.FC<SuggestedRepliesProps> = ({
  activity,
  ticket,
  asking,
  draft,
}) => {
  const suggestions =
    // A message going out takes the box's text with it, so they wait for what it starts.
    asking ||
    draft.shellMode ||
    ticket.status === 'running' ||
    draft.content.trim() ||
    draft.send.isPending
      ? undefined
      : suggestedReplies(activity, ticket.dismissedReplies);

  return suggestions ? (
    <ReplyChips
      key={suggestions.id}
      ticketKey={ticket.key}
      suggestions={suggestions}
      draft={draft}
    />
  ) : null;
};

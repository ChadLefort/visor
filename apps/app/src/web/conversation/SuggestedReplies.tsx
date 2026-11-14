import type { Message, TicketStatus } from '@visor/shared/types';
import { Button, IconButton } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { Reply, X } from 'lucide-react';
import type * as React from 'react';
import { useId, useState } from 'react';
import { Toolbar } from 'react-aria-components';

import type { useComposerDraft } from './composer/useComposerDraft';
import { type SuggestedReplies as Suggestions, suggestedReplies } from './presentation';
import './assets/suggested-replies.css';

type Draft = ReturnType<typeof useComposerDraft>;

type ReplyChipsProps = { suggestions: Suggestions; draft: Draft };

// Each sends just its own words through the composer, as if typed. They all go as soon as one is
// picked, and come back only if it fails to send.
const ReplyChips: React.FC<ReplyChipsProps> = ({ suggestions, draft: { send, authenticated } }) => {
  // One id for the set, so a retried pick is delivered once.
  const [requestId] = useState(() => crypto.randomUUID());
  // Dismissed for this offer only: the next turn's replies show again.
  const [dismissed, setDismissed] = useState(false);
  const heading = useId();

  if (dismissed || !authenticated || (send.variables?.requestId === requestId && !send.isError))
    return null;

  // Headed by the question they answer, or plainly for replies offered before it was asked for.
  // The question is read as their description, as their name says what they are.
  // The dismiss button sits outside the toolbar, so the arrow keys and Shift+Tab from the composer
  // land on the replies, and before it, so it's drawn in the card's corner.
  return (
    <div className="suggested-replies-frame">
      <IconButton
        label="Dismiss suggested replies"
        className="suggested-replies-dismiss"
        onPress={() => setDismissed(true)}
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
  status: TicketStatus;
  /** An open question takes the composer's place, and its answers come first. */
  asking: boolean;
  draft: Draft;
};

/** The replies the agent offered at the end of its turn, while the composer is empty. */
export const SuggestedReplies: React.FC<SuggestedRepliesProps> = ({
  activity,
  status,
  asking,
  draft,
}) => {
  const suggestions =
    // A message going out takes the box's text with it, so they wait for what it starts.
    asking ||
    draft.shellMode ||
    status === 'running' ||
    draft.content.trim() ||
    draft.send.isPending
      ? undefined
      : suggestedReplies(activity);

  return suggestions ? (
    <ReplyChips key={suggestions.id} suggestions={suggestions} draft={draft} />
  ) : null;
};

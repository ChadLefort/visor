import { SentinelMark } from '@visor/ui/SentinelMark';
import type * as React from 'react';

import { MarkdownBlocks } from '@/web/shared/markdown/Markdown';

import { splitStreaming } from './streaming-markdown';
import type { LiveReply } from './useLiveReplies';
import { useRevealedText } from './useRevealedText';

type LiveReplyMessageProps = {
  text: string;
  /** Whether the reply reveals as it arrives; a message that doesn't is only `children`. */
  live?: LiveReply;
  /** The stored message, which shows once all of the reply does. */
  children?: React.ReactNode;
};

type RevealingReplyProps = { text: string; fresh: boolean; children?: React.ReactNode };

// The settled head keeps the same text as the reply grows, so only the tail renders again. Both
// share one body, so the gap between them is the one the whole reply has once it's done. The text
// shows a few words at a time, each fading in.
const RevealingReply: React.FC<RevealingReplyProps> = ({ text, fresh, children }) => {
  const shown = useRevealedText(text, fresh);

  if (children && shown.length === text.length) return children;

  const { head, tail } = splitStreaming(shown);

  return (
    <div className="message message-assistant message-partial">
      <span className="message-avatar agent-avatar">
        <SentinelMark />
      </span>
      <div className="message-body">
        <div className="message-heading">
          <strong>Visor</strong>
          <span>streaming</span>
          <span className="streaming-dot" />
        </div>
        <div className="message-text">
          <div className="markdown-body">
            {head && <MarkdownBlocks text={head} />}
            {tail && <MarkdownBlocks text={tail} streaming />}
          </div>
          <span className="cursor" aria-hidden="true" />
        </div>
      </div>
    </div>
  );
};

export const LiveReplyMessage: React.FC<LiveReplyMessageProps> = ({ text, live, children }) =>
  live ? (
    <RevealingReply text={text} fresh={live.fresh}>
      {children}
    </RevealingReply>
  ) : (
    children
  );

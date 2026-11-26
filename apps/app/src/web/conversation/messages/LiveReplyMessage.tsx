import { SentinelMark } from '@visor/ui/SentinelMark';
import type * as React from 'react';
import { useEffect, useState } from 'react';

import { MarkdownBlocks, StreamCursor } from '@/web/shared/markdown/Markdown';
import { StreamRun, withCursor } from '@/web/shared/markdown/stream-cursor';

import { splitStreaming } from './streaming-markdown';
import type { LiveReply } from './useLiveReplies';
import { useRevealedText } from './useRevealedText';

/** How long the cursor takes to go once the whole reply shows, like the greeting's `typed-caret` in typed-text.css. */
const CURSOR_END_MS = 1200;

type LiveReplyMessageProps = {
  text: string;
  /** Whether the reply reveals as it arrives; a message that doesn't is only `children`. */
  live?: LiveReply;
  children?: React.ReactNode;
};

type RevealingReplyProps = {
  text: string;
  fresh: boolean;
  children?: React.ReactNode;
};

const useCursorEnd = (done: boolean, drawn: boolean) => {
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!done || !drawn || gone) return;

    const timer = setTimeout(() => setGone(true), CURSOR_END_MS);

    return () => clearTimeout(timer);
  }, [done, drawn, gone]);

  return gone;
};

// The head keeps its text as the reply grows, so only the tail renders again.
const RevealingReply: React.FC<RevealingReplyProps> = ({ text, fresh, children }) => {
  const ended = Boolean(children);
  const { shown, still, run } = useRevealedText(text, fresh, ended);
  const drawn = !still;
  const done = ended && shown.length === text.length;
  const gone = useCursorEnd(done, drawn);

  if (done && (gone || !drawn)) return children;

  const { head, tail } = splitStreaming(shown);
  const marked = drawn ? withCursor(tail) : tail;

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
        <div className="message-text" data-cursor-end={done ? '' : undefined}>
          <div className="markdown-body">
            {head && <MarkdownBlocks text={head} />}
            <StreamRun value={run}>
              {tail && <MarkdownBlocks text={marked ?? tail} streaming />}
            </StreamRun>
            {drawn && marked === undefined && <StreamCursor />}
          </div>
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

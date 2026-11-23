import { SentinelMark } from '@visor/ui/SentinelMark';
import type * as React from 'react';
import { useEffect, useState } from 'react';

import { MarkdownBlocks, StreamCursor } from '@/web/shared/markdown/Markdown';
import { StreamRun, withCursor } from '@/web/shared/markdown/stream-cursor';

import { splitStreaming } from './streaming-markdown';
import type { LiveReply } from './useLiveReplies';
import { useRevealedText } from './useRevealedText';

/** Whether a typing reply draws the block cursor after its newest letter. Without it, it types the same. */
const REPLY_CURSOR = true;

/**
 * How long the cursor takes to go once the whole reply shows: it blinks and goes as the greeting's
 * caret does (`typed-caret` in typed-text.css: lit, dark, lit for 0.4 s each, then dark for good),
 * and then the stored message takes its place.
 */
const CURSOR_END_MS = 1200;

type LiveReplyMessageProps = {
  text: string;
  /** Whether the reply reveals as it arrives; a message that doesn't is only `children`. */
  live?: LiveReply;
  /** Draws the block cursor while it types. */
  cursor?: boolean;
  /** The stored message, which shows once all of the reply does. */
  children?: React.ReactNode;
};

type RevealingReplyProps = {
  text: string;
  fresh: boolean;
  cursor: boolean;
  children?: React.ReactNode;
};

// Once all of the stored message shows, the cursor ends before the message takes its place.
const useCursorEnd = (done: boolean, cursor: boolean) => {
  const [gone, setGone] = useState(false);

  useEffect(() => {
    if (!done || gone) return;

    const timer = setTimeout(() => setGone(true), cursor ? CURSOR_END_MS : 0);

    return () => clearTimeout(timer);
  }, [done, gone, cursor]);

  return gone;
};

// The head, the reply's blocks before its last blank line, keeps the same text as the reply grows,
// so only the tail renders again. Both share one body, so the gap between them is the one the
// whole reply has once it's done.
const RevealingReply: React.FC<RevealingReplyProps> = ({ text, fresh, cursor, children }) => {
  const ended = Boolean(children);
  const { shown, still, run } = useRevealedText(text, fresh, ended);
  const drawn = cursor && !still;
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

export const LiveReplyMessage: React.FC<LiveReplyMessageProps> = ({
  text,
  live,
  cursor = REPLY_CURSOR,
  children,
}) =>
  live ? (
    <RevealingReply text={text} fresh={live.fresh} cursor={cursor}>
      {children}
    </RevealingReply>
  ) : (
    children
  );

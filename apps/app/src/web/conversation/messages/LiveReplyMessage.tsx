import { LoadingRing } from '@visor/ui/feedback/LoadingRing';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import type * as React from 'react';
import { useEffect, useState } from 'react';

import { MarkdownBlocks, StreamCursor } from '~/web/shared/markdown/Markdown';
import { StreamRun, withCursor } from '~/web/shared/markdown/stream-cursor';

import { splitStreaming } from './streaming-markdown';
import type { LiveReply } from './useLiveReplies';
import { useRevealedText } from './useRevealedText';

const CURSOR_END_MS = 1200;

type LiveReplyMessageProps = {
  text: string;
  live?: LiveReply;
  ended?: boolean;
  streamKey?: readonly unknown[];
  children?: React.ReactNode;
};

type RevealingReplyProps = {
  text: string;
  fresh: boolean;
  ended: boolean;
  streamKey?: readonly unknown[];
  children?: React.ReactNode;
};

const useCursorEnd = (done: boolean, drawn: boolean) => {
  const [gone, setGone] = useState(false);

  if (gone && !done) setGone(false);

  useEffect(() => {
    if (!done || !drawn || gone) return;

    const timer = setTimeout(() => setGone(true), CURSOR_END_MS);

    return () => clearTimeout(timer);
  }, [done, drawn, gone]);

  return gone;
};

type PartialReplyProps = {
  shown: string;
  cursor: boolean;
  done: boolean;
  run: React.ContextType<typeof StreamRun>;
};

// The head keeps its text as the reply grows, so only the tail renders again.
const PartialReply: React.FC<PartialReplyProps> = ({ shown, cursor, done, run }) => {
  const { head, tail } = splitStreaming(shown);
  const marked = cursor ? withCursor(tail) : tail;

  return (
    <div className="message message-assistant message-partial">
      <span className="message-avatar agent-avatar">
        <MascotMark />
      </span>
      <div className="message-body">
        <div className="message-heading">
          <strong>Visor</strong>
          <span>streaming</span>
          <LoadingRing size={12} />
        </div>
        <div className="message-text" data-cursor-end={done ? '' : undefined}>
          <div className="markdown-body">
            {head && <MarkdownBlocks text={head} />}
            <StreamRun value={run}>
              {tail && <MarkdownBlocks text={marked ?? tail} streaming />}
            </StreamRun>
            {cursor && marked === undefined && <StreamCursor />}
          </div>
        </div>
      </div>
    </div>
  );
};

const RevealingReply: React.FC<RevealingReplyProps> = ({
  text,
  fresh,
  ended,
  streamKey,
  children,
}) => {
  const { shown, still, run } = useRevealedText(text, fresh, ended, streamKey);
  const drawn = !still;
  const done = ended && shown.length === text.length;
  const gone = useCursorEnd(done, drawn);

  if (children && done && (gone || !drawn)) return children;

  return <PartialReply shown={shown} cursor={drawn && !(done && gone)} done={done} run={run} />;
};

export const LiveReplyMessage: React.FC<LiveReplyMessageProps> = ({
  text,
  live,
  ended = false,
  streamKey,
  children,
}) =>
  live ? (
    <RevealingReply
      text={text}
      fresh={live.fresh}
      ended={ended || Boolean(children)}
      streamKey={children ? undefined : streamKey}
    >
      {children}
    </RevealingReply>
  ) : (
    children
  );

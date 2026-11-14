import { SentinelMark } from '@visor/ui/SentinelMark';
import type * as React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { MarkdownBlocks, StreamCursor } from '@/web/shared/markdown/Markdown';
import { withCursor } from '@/web/shared/markdown/stream-cursor';

import { splitStreaming } from './streaming-markdown';
import type { LiveReply } from './useLiveReplies';
import { STEP_MS, useRevealedText } from './useRevealedText';

/** How long the cursor takes to fade once the whole reply shows, before the stored message does. */
const CURSOR_OUT_MS = 350;

type LiveReplyMessageProps = {
  text: string;
  /** Whether the reply reveals as it arrives; a message that doesn't is only `children`. */
  live?: LiveReply;
  /** The stored message, which shows once all of the reply does. */
  children?: React.ReactNode;
};

type RevealingReplyProps = { text: string; fresh: boolean; children?: React.ReactNode };

/**
 * Words a step lets out start fading one after another across the step, in reading order, rather
 * than together. Only new spans are timed; those already there keep the timing they had, and
 * those there when a reply that was already streaming first shows don't fade at all.
 */
const useStaggeredWords = (fresh: boolean) => {
  const body = useRef<HTMLDivElement>(null);
  const fading = useRef(fresh);

  useLayoutEffect(() => {
    const arrived = body.current?.querySelectorAll<HTMLElement>('.stream-word:not([data-timed])');

    if (!arrived?.length) return;

    const gap = STEP_MS / arrived.length;

    for (const [index, word] of arrived.entries()) {
      if (fading.current) word.style.animationDelay = `${Math.round(index * gap)}ms`;
      else word.style.animation = 'none';

      word.dataset.timed = '';
    }

    fading.current = true;
  });

  return body;
};

// Once all of the stored message shows, the cursor fades before the message takes its place.
const useCursorOut = (done: boolean, still: boolean) => {
  const [out, setOut] = useState(false);

  useEffect(() => {
    if (!done || out) return;

    const timer = setTimeout(() => setOut(true), still ? 0 : CURSOR_OUT_MS);

    return () => clearTimeout(timer);
  }, [done, out, still]);

  return out;
};

// The settled head keeps the same text as the reply grows, so only the tail renders again. A
// block joins the head once its words are done fading, so none of them stops partway. Both share
// one body, so the gap between them is the one the whole reply has once it's done.
const RevealingReply: React.FC<RevealingReplyProps> = ({ text, fresh, children }) => {
  const { shown, settled, still } = useRevealedText(text, fresh);
  const body = useStaggeredWords(fresh);
  const done = Boolean(children) && shown.length === text.length;
  const out = useCursorOut(done, still);

  if (done && (out || still)) return children;

  const split = splitStreaming(shown.slice(0, settled)).head.length;
  const head = shown.slice(0, split);
  const tail = shown.slice(split);
  const marked = still ? tail : withCursor(tail);

  return (
    <div className="message message-assistant message-partial stream-reply">
      <span className="message-avatar agent-avatar">
        <SentinelMark />
      </span>
      <div className="message-body">
        <div className="message-heading">
          <strong>Visor</strong>
          <span>streaming</span>
          <span className="streaming-dot" />
        </div>
        <div className="message-text" data-cursor-out={done ? '' : undefined}>
          <div className="markdown-body" ref={body}>
            {head && <MarkdownBlocks text={head} />}
            {tail && <MarkdownBlocks text={marked ?? tail} streaming />}
            {!still && marked === undefined && <StreamCursor />}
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

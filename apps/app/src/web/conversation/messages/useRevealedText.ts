import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { getLivePartial, partialChannelKey, subscribeLivePartial } from '~/web/data/live-partial';

import { commonLength, followText, lengthensLine, startReveal, stepReveal } from './reveal';

type Drawn = { text: string; shown: number };

const typedAfter = (text: string, mark: number, shown: number) => text.slice(mark, shown).trimEnd();

type Run = { element?: HTMLSpanElement; before: string; typed: string };

const paint = (run: Run) => {
  const text = run.before + run.typed;

  if (run.element && run.element.textContent !== text) run.element.textContent = text;
};

const attachRun = (run: Run, before: string, element: HTMLSpanElement) => {
  run.element = element;
  run.before = before;
  paint(run);

  return () => {
    if (run.element === element) run.element = undefined;
  };
};

const prefersStill = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const needsCommit = (
  text: string,
  mark: number,
  shown: number,
  ended: boolean,
  hasRunElement: boolean,
) => {
  if ((ended && shown === text.length) || !hasRunElement) return true;

  const visibleEnd = text.slice(0, shown).trimEnd().length;

  return visibleEnd > mark && !lengthensLine(text, mark, visibleEnd);
};

type RevealRefs = {
  reveal: { current: ReturnType<typeof startReveal> };
  run: { current: Run };
  base: { current: { drawn: Drawn; mark: number } };
  ended: { current: boolean };
  frame: { current: number | undefined };
  liveText: { current: string };
};

const startRevealLoop = (
  refs: RevealRefs,
  options: {
    channelKey: string | undefined;
    ended: boolean;
    still: boolean;
    needsFrame: boolean;
    commit: (drawn: Drawn) => void;
  },
) => {
  const cancel = () => {
    if (refs.frame.current !== undefined) {
      cancelAnimationFrame(refs.frame.current);
      refs.frame.current = undefined;
    }
  };

  const step = (now: number) => {
    refs.frame.current = undefined;

    const { drawn: from, mark } = refs.base.current;
    const isEnded = refs.ended.current;

    paint(refs.run.current);
    refs.reveal.current = stepReveal(refs.reveal.current, now, isEnded);

    const { shown } = refs.reveal.current;

    if (shown !== from.shown) {
      if (needsCommit(from.text, mark, shown, isEnded, Boolean(refs.run.current.element))) {
        options.commit({ text: from.text, shown });
      } else {
        refs.run.current.typed = typedAfter(from.text, mark, shown);
        paint(refs.run.current);
      }
    }

    if (refs.reveal.current.shown < refs.reveal.current.text.length) {
      refs.frame.current = requestAnimationFrame(step);
    }
  };

  const schedule = () => {
    if (refs.frame.current === undefined) refs.frame.current = requestAnimationFrame(step);
  };

  if (options.needsFrame || refs.reveal.current.shown < refs.reveal.current.text.length) {
    schedule();
  }

  const unsubscribe =
    options.channelKey && !options.ended
      ? subscribeLivePartial(options.channelKey, (incoming) => {
          refs.liveText.current = incoming;

          if (options.still) {
            options.commit({ text: incoming, shown: incoming.length });

            return;
          }

          const { drawn: from, mark } = refs.base.current;
          const kept = commonLength(incoming, from.text.slice(0, from.shown));

          refs.reveal.current = followText(refs.reveal.current, incoming, refs.ended.current);

          if (kept < mark) {
            options.commit({ text: incoming, shown: kept });
          } else {
            refs.base.current = { drawn: { text: incoming, shown: kept }, mark };
            schedule();
          }
        })
      : undefined;

  return () => {
    unsubscribe?.();
    cancel();
  };
};

export const useRevealedText = (
  text: string,
  fresh: boolean,
  ended: boolean,
  streamKey?: readonly unknown[],
) => {
  const channelKey = streamKey ? partialChannelKey(streamKey) : undefined;
  const latestChannel = channelKey && !ended ? getLivePartial(channelKey) : undefined;
  const sourceText = latestChannel && latestChannel.length > text.length ? latestChannel : text;

  const [still] = useState(prefersStill);

  const [start] = useState(() =>
    startReveal(sourceText, fresh && !still ? 0 : sourceText.length, ended),
  );

  const [drawn, setDrawn] = useState<Drawn>({ text: sourceText, shown: start.shown });
  const reveal = useRef(start);
  const run = useRef<Run>({ before: '', typed: '' });
  const base = useRef({ drawn, mark: 0 });
  const endedRef = useRef(ended);
  const frameRef = useRef<number | undefined>(undefined);
  const liveTextRef = useRef(sourceText);

  let next =
    drawn.text === sourceText
      ? drawn
      : { text: sourceText, shown: commonLength(sourceText, drawn.text.slice(0, drawn.shown)) };

  if (still && next.shown < sourceText.length) {
    next = { text: sourceText, shown: sourceText.length };
  }

  if (next !== drawn) setDrawn(next);

  useLayoutEffect(() => {
    endedRef.current = ended;
    liveTextRef.current = sourceText;

    const mark = drawn.text.slice(0, drawn.shown).trimEnd().length;

    const targetText =
      sourceText.length >= drawn.text.length &&
      sourceText.startsWith(drawn.text.slice(0, drawn.shown))
        ? sourceText
        : drawn.text;

    if (reveal.current.text !== targetText) {
      reveal.current = followText(reveal.current, targetText, ended);
    }

    base.current = { drawn: { text: targetText, shown: drawn.shown }, mark };
    run.current.typed = typedAfter(targetText, mark, reveal.current.shown);
    paint(run.current);
  }, [drawn, ended, sourceText]);

  const waiting = next.shown < sourceText.length || Boolean(channelKey && !ended);

  useEffect(() => {
    if (!waiting) return;

    return startRevealLoop(
      { reveal, run, base, ended: endedRef, frame: frameRef, liveText: liveTextRef },
      {
        channelKey,
        ended,
        still,
        needsFrame: next.shown < sourceText.length,
        commit: setDrawn,
      },
    );
  }, [waiting, ended, channelKey, still, next.shown, sourceText.length]);

  const attach = (before: string) => (element: HTMLSpanElement) =>
    attachRun(run.current, before, element);

  return { shown: next.text.slice(0, next.shown), still, run: attach };
};

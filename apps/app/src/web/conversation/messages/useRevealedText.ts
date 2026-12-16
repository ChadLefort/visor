import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { partialChannelKey, useLivePartial } from '~/web/data/live-partial';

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
};

const startRevealLoop = (refs: RevealRefs, commit: (drawn: Drawn) => void) => {
  let frame: number | undefined;

  const step = (now: number) => {
    frame = undefined;

    const { drawn: from, mark } = refs.base.current;
    const isEnded = refs.ended.current;

    paint(refs.run.current);
    refs.reveal.current = stepReveal(refs.reveal.current, now, isEnded);

    const { shown } = refs.reveal.current;

    if (shown !== from.shown) {
      if (needsCommit(from.text, mark, shown, isEnded, Boolean(refs.run.current.element))) {
        commit({ text: from.text, shown });
      } else {
        refs.run.current.typed = typedAfter(from.text, mark, shown);
        paint(refs.run.current);
      }
    }

    if (refs.reveal.current.shown < refs.reveal.current.text.length) {
      frame = requestAnimationFrame(step);
    }
  };

  frame = requestAnimationFrame(step);

  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
  };
};

export const useRevealedText = (
  text: string,
  fresh: boolean,
  ended: boolean,
  streamKey?: readonly unknown[],
) => {
  const live = useLivePartial(streamKey && !ended ? partialChannelKey(streamKey) : undefined);
  const sourceText = live && live.length > text.length && live.startsWith(text) ? live : text;

  const [still] = useState(prefersStill);

  const [start] = useState(() =>
    startReveal(sourceText, fresh && !still ? 0 : sourceText.length, ended),
  );

  const [drawn, setDrawn] = useState<Drawn>({ text: sourceText, shown: start.shown });
  const reveal = useRef(start);
  const run = useRef<Run>({ before: '', typed: '' });
  const base = useRef({ drawn, mark: 0 });
  const endedRef = useRef(ended);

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

    const mark = drawn.text.slice(0, drawn.shown).trimEnd().length;

    if (reveal.current.text !== drawn.text) {
      reveal.current = followText(reveal.current, drawn.text, ended);
    }

    base.current = { drawn, mark };
    run.current.typed = typedAfter(drawn.text, mark, reveal.current.shown);
    paint(run.current);
  }, [drawn, ended]);

  const waiting = next.shown < sourceText.length;

  useEffect(() => {
    if (!waiting) return;

    return startRevealLoop({ reveal, run, base, ended: endedRef }, setDrawn);
  }, [waiting, ended, next.shown, sourceText.length]);

  const attach = (before: string) => (element: HTMLSpanElement) =>
    attachRun(run.current, before, element);

  return { shown: next.text.slice(0, next.shown), still, run: attach };
};

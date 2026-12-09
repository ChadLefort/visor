import { useEffect, useLayoutEffect, useRef, useState } from 'react';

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

export const useRevealedText = (text: string, fresh: boolean, ended: boolean) => {
  const [still] = useState(prefersStill);
  const [start] = useState(() => startReveal(text, fresh && !still ? 0 : text.length, ended));
  const [drawn, setDrawn] = useState<Drawn>({ text, shown: start.shown });
  const reveal = useRef(start);
  const run = useRef<Run>({ before: '', typed: '' });
  const base = useRef({ drawn, mark: 0 });

  let next =
    drawn.text === text
      ? drawn
      : { text, shown: commonLength(text, drawn.text.slice(0, drawn.shown)) };

  if (still && next.shown < text.length) next = { text, shown: text.length };

  if (next !== drawn) setDrawn(next);

  useLayoutEffect(() => {
    const mark = drawn.text.slice(0, drawn.shown).trimEnd().length;

    if (reveal.current.text !== drawn.text) {
      reveal.current = followText(reveal.current, drawn.text, ended);
    }

    base.current = { drawn, mark };
    run.current.typed = typedAfter(drawn.text, mark, reveal.current.shown);
    paint(run.current);
  }, [drawn, ended]);

  const waiting = next.shown < text.length;

  useEffect(() => {
    if (!waiting) return;

    let frame = requestAnimationFrame(function step(now) {
      const { drawn: from, mark } = base.current;

      paint(run.current);
      reveal.current = stepReveal(reveal.current, now, ended);

      const { shown } = reveal.current;

      if (
        shown !== from.shown &&
        (shown === from.text.length ||
          !run.current.element ||
          !lengthensLine(from.text, mark, shown))
      ) {
        setDrawn({ text: from.text, shown });
      } else run.current.typed = typedAfter(from.text, mark, shown);

      frame = requestAnimationFrame(step);
    });

    return () => cancelAnimationFrame(frame);
  }, [waiting, ended]);

  const attach = (before: string) => (element: HTMLSpanElement) =>
    attachRun(run.current, before, element);

  return { shown: text.slice(0, next.shown), still, run: attach };
};

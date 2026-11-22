import { IDLE_MS } from '@visor/brand/intro';

import { eyeOf, REACH, readAlong } from '@/web/shared/sentinel-eye';

const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

// Where the caret sits across the composer, as a whole number of mark pixels either side of centre.
// The editor keeps the page's selection on its caret, so the selection's box is the caret's.
const caretColumn = (content: Element) => {
  const selection = getSelection();
  const caret = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : undefined;
  const box = content.getBoundingClientRect();

  if (!caret || !box.width || (!caret.left && !caret.top)) return;

  const across = Math.min(1, Math.max(0, (caret.left - box.left) / box.width));

  return Math.round(-REACH + 2 * REACH * across);
};

/**
 * The greeting's Sentinel watches typing: first its own greeting as it types out, then the owner's
 * in the composer, following the caret from left to right and looking back up a second after the
 * typing stops.
 */
export const watchTyping = (section: HTMLElement | null) => {
  if (!section) return;

  const eye = eyeOf(() => section.querySelector('.new-chat-mark .sentinel-pupil'));

  const stopReading = readAlong(
    eye,
    section.querySelector('#new-chat-title')?.textContent?.length ?? 0,
  );

  let idle: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;

  const typed = (event: Event) => {
    const content =
      event.target instanceof Element && event.target.closest('.composer-wrap .cm-content');

    if (!content) return;

    stopReading();

    if (event instanceof KeyboardEvent && !CARET_KEYS.has(event.key)) return;

    // CodeMirror applies the edit before the next frame, so the caret is measured then.
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => eye.look(caretColumn(content) ?? eye.looking(), REACH));
    clearTimeout(idle);
    idle = setTimeout(() => eye.look(0, 0), IDLE_MS);
  };

  section.addEventListener('input', typed);
  section.addEventListener('keyup', typed);

  return () => {
    section.removeEventListener('input', typed);
    section.removeEventListener('keyup', typed);
    stopReading();
    cancelAnimationFrame(frame);
    eye.stop();
    clearTimeout(idle);
  };
};

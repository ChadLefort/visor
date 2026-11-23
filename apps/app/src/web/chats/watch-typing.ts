import { IDLE_MS, READ_REACH, readingColumn } from '@visor/brand/intro';

import { eyeOf, readAlong } from '@/web/shared/sentinel-eye';

const CARET_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End']);

// The pupil's column for where the caret sits across the composer. The editor keeps the page's
// selection on its caret, so the selection's box is the caret's.
const caretColumn = (content: Element) => {
  const selection = getSelection();
  const caret = selection?.rangeCount ? selection.getRangeAt(0).getBoundingClientRect() : undefined;
  const box = content.getBoundingClientRect();

  if (!caret || !box.width || (!caret.left && !caret.top)) return;

  return readingColumn((caret.left - box.left) / box.width);
};

/**
 * The greeting's Sentinel watches typing: its own greeting as it types out, when it `readsGreeting`,
 * and the owner's in the composer, following the caret from left to right and looking back up a
 * second after the typing stops.
 */
export const watchTyping = (readsGreeting: boolean) => (section: HTMLElement | null) => {
  if (!section) return;

  const eye = eyeOf(() => section.querySelector('.new-chat-mark .sentinel-pupil'));

  const stopReading = readAlong(
    eye,
    readsGreeting ? (section.querySelector('#new-chat-title')?.textContent?.length ?? 0) : 0,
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
    frame = requestAnimationFrame(() =>
      eye.look(caretColumn(content) ?? eye.looking(), READ_REACH),
    );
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

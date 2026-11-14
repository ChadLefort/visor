import { useEffect } from 'react';

import { revealTypedField } from './pinned-bar';

const createViewportUpdate = (viewport: VisualViewport, root: HTMLElement) => {
  // An installed app shrinks the whole window for the keyboard, not just the visual viewport, so
  // the keyboard is measured against the tallest the page has been at this width.
  let width = 0;
  let full = 0;
  let height = 0;

  return () => {
    // Zoom changes the visible area, not the app's layout or the user's chosen pan.
    if (viewport.scale !== 1) {
      delete root.dataset.keyboard;

      return;
    }

    root.style.setProperty('--visual-viewport-height', `${viewport.height}px`);

    if (window.innerWidth !== width) {
      width = window.innerWidth;
      full = 0;
    }

    full = Math.max(full, window.innerHeight, viewport.height);

    // A software keyboard takes well over a hundred pixels; smaller changes are browser chrome.
    const keyboard = full - viewport.height > 150;

    if (keyboard) root.dataset.keyboard = '';
    else delete root.dataset.keyboard;

    // Only a page that fits the screen is held at the top; one that scrolls, like Settings, is
    // left where iOS puts it, with the focused field in view.
    const fits = document.body.scrollHeight <= Math.max(window.innerHeight, viewport.height) + 1;

    // iOS can leave either kind of scroll behind after the keyboard has gone away.
    if (fits && (viewport.offsetTop > 0 || window.scrollY !== 0)) {
      window.scrollTo({ top: 0, left: window.scrollX, behavior: 'instant' });
    }

    // Once the keyboard has settled at a new height, the field being typed in goes above it.
    if (keyboard && viewport.height !== height) revealTypedField();

    height = viewport.height;
  };
};

// Moving to another field with the keyboard up can step a pinned bar aside under it.
const revealOnFocus = () => {
  if (document.documentElement.hasAttribute('data-keyboard')) revealTypedField();
};

/**
 * Shares the part of the screen the keyboard leaves as `--visual-viewport-height`, and marks the
 * root with `data-keyboard` while it's up. iOS shrinks only the visual viewport for the keyboard,
 * then pans the page, which slides the header off the top; sizing to it and holding the page at
 * the top keeps the header and the end of a list in view. With the keyboard up, the field being
 * typed in is scrolled above it, as pinned bars step aside for it.
 */
export const useVisualViewport = () => {
  useEffect(() => {
    const viewport = window.visualViewport;

    if (!viewport) return;

    const root = document.documentElement;
    const update = createViewportUpdate(viewport, root);

    // iOS can bring the page back from the app switcher, or a frozen tab, at a new size without a
    // viewport resize this page hears, leaving the app squeezed into the height it had as a
    // thumbnail. So it measures again whenever it's shown, and once more a frame later, by when iOS
    // has settled the size.
    const shown = () => {
      if (document.visibilityState !== 'visible') return;

      update();
      requestAnimationFrame(update);
    };

    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update);
    window.addEventListener('pageshow', shown);
    window.addEventListener('focus', shown);
    document.addEventListener('visibilitychange', shown);
    document.addEventListener('focusin', revealOnFocus);

    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update);
      window.removeEventListener('pageshow', shown);
      window.removeEventListener('focus', shown);
      document.removeEventListener('visibilitychange', shown);
      document.removeEventListener('focusin', revealOnFocus);
      root.style.removeProperty('--visual-viewport-height');
      delete root.dataset.keyboard;
    };
  }, []);
};

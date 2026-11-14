import { useEffect } from 'react';

/** On the root while focus sits where the Tab key moved it. */
const TAB_FOCUS = 'data-tab-focus';

// Browsers and React Aria count every focused text field as focus-visible, even one a click or an
// opening popover focused. Text fields ring only under this mark (base.css), so after Tab alone.
export const trackTabFocus = (root: Document) => {
  const html = root.documentElement;
  let tabbing = false;

  const onKeyDown = (event: KeyboardEvent) => {
    tabbing = event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey;
  };

  const onKeyUp = () => {
    tabbing = false;
  };

  // React Aria hides a ring once the pointer is used, and a tabbed field's ring goes with it.
  const onPointerDown = () => {
    tabbing = false;
    html.removeAttribute(TAB_FOCUS);
  };

  const onFocusIn = () => html.toggleAttribute(TAB_FOCUS, tabbing);

  root.addEventListener('keydown', onKeyDown, true);
  root.addEventListener('keyup', onKeyUp, true);
  root.addEventListener('pointerdown', onPointerDown, true);
  root.addEventListener('focusin', onFocusIn, true);

  return () => {
    root.removeEventListener('keydown', onKeyDown, true);
    root.removeEventListener('keyup', onKeyUp, true);
    root.removeEventListener('pointerdown', onPointerDown, true);
    root.removeEventListener('focusin', onFocusIn, true);
    html.removeAttribute(TAB_FOCUS);
  };
};

export const useTabFocus = () => {
  useEffect(() => trackTabFocus(document), []);
};

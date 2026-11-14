// Chrome opens a menu for Shift+F10 and the menu key by itself, but WebKit, the Mac app's engine,
// doesn't, so either key opens the focused item's menu here, and once.
const isMenuKey = (event: KeyboardEvent) =>
  event.key === 'ContextMenu' ||
  (event.key === 'F10' && event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey);

/** Opens the menu of the focused item marked `data-context-menu` from the keyboard. */
export const listenForMenuKey = (document: Document) => {
  const down = (event: KeyboardEvent) => {
    if (event.defaultPrevented || !isMenuKey(event)) return;

    // The target is the light DOM host of a row in a shadow root, like the file tree's, which is
    // where the mark is; the event still goes to the row itself.
    const marked =
      event.target instanceof Element ? event.target.closest('[data-context-menu]') : null;

    if (!marked) return;

    const [focused] = event.composedPath();
    const target = focused instanceof Element ? focused : marked;

    // At the focused item's corner, since a shadow root's row reaches the page as its host.
    const { left, bottom } = target.getBoundingClientRect();

    const opened = !target.dispatchEvent(
      new MouseEvent('contextmenu', {
        bubbles: true,
        composed: true,
        cancelable: true,
        clientX: left,
        clientY: bottom,
      }),
    );

    if (opened) event.preventDefault();
  };

  // Captured, because React Aria's keyboard handling stops keys from bubbling.
  document.addEventListener('keydown', down, true);

  return () => document.removeEventListener('keydown', down, true);
};

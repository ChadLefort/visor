import type { ScrollBoxRenderable } from '@opentui/core';

export const SCROLL_HINT = 'Ctrl-D and Ctrl-U scroll';

const SCROLLS: Record<string, number> = {
  'ctrl+d': 0.5,
  pagedown: 0.5,
  'ctrl+u': -0.5,
  pageup: -0.5,
};

export const scrollByKey = (box: ScrollBoxRenderable | null, key: string) => {
  const by = SCROLLS[key];

  if (!box || by === undefined || box.scrollHeight <= box.viewport.height) return false;

  box.scrollBy(by, 'viewport');

  return true;
};

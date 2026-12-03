import type { KeyboardEvent } from 'react';

/**
 * React Aria's Autocomplete copies each key from its input onto the list. WebKit, which the desktop
 * app runs on, goes back a page when Backspace lands on something that isn't editable, so the
 * delete keys stay with the input as a capture handler on one of its ancestors.
 */
export const keepDeleteKeys = (event: KeyboardEvent<HTMLElement>) => {
  if (event.key === 'Backspace' || event.key === 'Delete') event.stopPropagation();
};

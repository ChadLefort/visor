import { PHONE_QUERY } from '@visor/ui/breakpoints';

import './assets/pinned-bars.css';

/**
 * Marks a bar pinned to the bottom of a phone, like the composer or a save bar, which steps aside
 * while the on-screen keyboard is up for a field outside it.
 */
export const PINNED_BAR = { 'data-pinned-bar': true } as const;

/** Phone layouts with a touch screen, where the keyboard is on screen. */
const TOUCH_PHONE = `${PHONE_QUERY} and (pointer: coarse)`;

/**
 * Brings back a pinned bar that stepped aside before something in it takes focus, like a reply
 * focusing the composer, since a hidden element can't be focused. Leaving the other field is
 * what brings the bar back.
 */
export const showPinnedBar = (inside: Element) => {
  const bar = inside.closest('[data-pinned-bar]');
  const active = document.activeElement;

  if (bar && !bar.contains(active) && active instanceof HTMLElement && !bar.checkVisibility())
    active.blur();
};

/**
 * Scrolls the field being typed in into what the keyboard leaves, once a pinned bar has stepped
 * aside for it.
 */
export const revealTypedField = () => {
  const field = document.activeElement;

  if (
    !(field instanceof HTMLElement) ||
    !field.matches(':read-write') ||
    field.closest('[data-pinned-bar]') ||
    !matchMedia(TOUCH_PHONE).matches
  )
    return;

  field.scrollIntoView({ block: 'nearest', inline: 'nearest' });
};

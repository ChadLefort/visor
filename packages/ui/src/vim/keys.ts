import type { MotionKey } from './motions';

export const isEditable = (target: EventTarget | null) =>
  target instanceof Element &&
  ((target instanceof HTMLElement && target.isContentEditable) ||
    Boolean(
      target.closest(
        'input:not([type="radio"], [type="checkbox"]), textarea, select, [role="textbox"], [role="searchbox"], [role="combobox"]',
      ),
    ));

/** The focused element, looking inside shadow roots like Pierre's tree. */
export const deepActiveElement = () => {
  let active = document.activeElement;

  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;

  return active;
};

const ARROWS = {
  down: 'ArrowDown',
  up: 'ArrowUp',
  left: 'ArrowLeft',
  right: 'ArrowRight',
  'half-down': 'PageDown',
  'half-up': 'PageUp',
  'page-down': 'PageDown',
  'page-up': 'PageUp',
} as const;

// Each press finds the target again, since moving focus can unmount the row that had it.
const press = (target: () => EventTarget | null, key: string, times = 1) => {
  for (let index = 0; index < times; index += 1)
    target()?.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true }),
    );
};

/** Plays a motion as the widget's own keys: arrows, Home and End, Page Down and Up. */
export const pressMotion = (target: () => EventTarget | null, { motion, count }: MotionKey) => {
  switch (motion) {
    case 'first':
    case 'last':
      if (count) {
        press(target, 'Home');
        press(target, 'ArrowDown', count - 1);
      } else press(target, motion === 'first' ? 'Home' : 'End');

      return;
    case 'center':
      return;
    default:
      press(target, ARROWS[motion], count);
  }
};

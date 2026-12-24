import type { KeyAction } from '@visor/shared/navigation/keybindings';
import { objectKeys } from '@visor/shared/object-keys';
import { createKeyReader } from '@visor/ui/keys/keymap';
import { vimKeyOwner } from '@visor/ui/vim/dom';
import { isEditable } from '@visor/ui/vim/keys';
import { scrollDistance } from '@visor/ui/vim/scroll-distance';
import type { ScrollStep } from '@visor/ui/vim/scroll-distance';

export type JumpAction = 'next-item' | 'previous-item' | 'next-section' | 'previous-section';

export type ScrollMove = ScrollStep | 'top' | 'bottom';

export type ScrollAction = ScrollMove | JumpAction;

const SCROLL_KEYS = {
  'scroll.half-down': 'scroll-half-down',
  'scroll.half-up': 'scroll-half-up',
  'scroll.page-down': 'scroll-page-down',
  'scroll.page-up': 'scroll-page-up',
  'scroll.line-down': 'scroll-line-down',
  'scroll.line-up': 'scroll-line-up',
  'scroll.top': 'top',
  'scroll.bottom': 'bottom',
  'scroll.next-item': 'next-item',
  'scroll.previous-item': 'previous-item',
  'scroll.next-section': 'next-section',
  'scroll.previous-section': 'previous-section',
} as const satisfies Partial<Record<KeyAction, ScrollAction>>;

const ACTIONS = objectKeys(SCROLL_KEYS);

export const isJump = (action: ScrollAction): action is JumpAction =>
  action.startsWith('next-') || action.startsWith('previous-');

export const scrollMove = (element: Element, move: ScrollMove, count = 1) => {
  if (move === 'top' || move === 'bottom') {
    element.scrollTo({ top: move === 'top' ? 0 : element.scrollHeight });
  } else element.scrollBy({ top: scrollDistance(move, element.clientHeight) * count });
};

export const stepOffset = (scroller: Element, items: Element[], forward: boolean) => {
  const top = scroller.getBoundingClientRect().top;
  const offsets = items.map((item) => item.getBoundingClientRect().top - top);

  return forward ? offsets.find((offset) => offset > 4) : offsets.findLast((offset) => offset < -4);
};

export const createScrollKeys = () => {
  const read = createKeyReader(ACTIONS);

  const onKey = (event: KeyboardEvent, owner?: Element | null): ScrollAction | undefined => {
    const [target] = event.composedPath();

    if (
      event.defaultPrevented ||
      event.isComposing ||
      !(target instanceof Element) ||
      isEditable(target) ||
      (owner !== undefined && (!owner || vimKeyOwner(target) !== owner))
    ) {
      read.reset();

      return undefined;
    }

    const action = read(event);

    return action && action !== 'pending' ? SCROLL_KEYS[action] : undefined;
  };

  return Object.assign(onKey, { reset: read.reset });
};

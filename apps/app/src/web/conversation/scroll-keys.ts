import type { KeyAction } from '@visor/shared/keybindings';
import { createKeyReader } from '@visor/ui/keys/keymap';
import { vimKeyOwner } from '@visor/ui/vim/dom';
import { isEditable } from '@visor/ui/vim/keys';

/** Steps to the next or previous message (or diff file), or to the next or previous turn. */
export type JumpAction = 'next-item' | 'previous-item' | 'next-section' | 'previous-section';

export type ScrollAction =
  | 'scroll-half-down'
  | 'scroll-half-up'
  | 'scroll-page-down'
  | 'scroll-page-up'
  | 'scroll-line-down'
  | 'scroll-line-up'
  | 'top'
  | 'bottom'
  | JumpAction;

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

const ACTIONS = Object.keys(SCROLL_KEYS) as (keyof typeof SCROLL_KEYS)[];

export const isJump = (action: ScrollAction): action is JumpAction =>
  action.startsWith('next-') || action.startsWith('previous-');

/** How far to scroll so the next or previous item starts at the top of the scroller. */
export const stepOffset = (scroller: Element, items: Element[], forward: boolean) => {
  const top = scroller.getBoundingClientRect().top;
  const offsets = items.map((item) => item.getBoundingClientRect().top - top);

  return forward ? offsets.find((offset) => offset > 4) : offsets.findLast((offset) => offset < -4);
};

// Vim-style scrolling, as the keymap binds it: Ctrl+D/U/F/B/E/Y, j, k, gg, G, { and }, [[ and ]] by
// default.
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

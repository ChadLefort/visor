import type { KeyAction } from '@visor/shared/keybindings';

import { createKeyReader, isModifierOnly, type KeyPress } from '../keys/keymap';

export type Motion =
  | 'down'
  | 'up'
  | 'left'
  | 'right'
  | 'first'
  | 'last'
  | 'half-down'
  | 'half-up'
  | 'page-down'
  | 'page-up'
  | 'center';

export type MotionKey = { motion: Motion; count?: number };

const MOTIONS = {
  'nav.down': 'down',
  'nav.up': 'up',
  'nav.left': 'left',
  'nav.right': 'right',
  'nav.first': 'first',
  'nav.last': 'last',
  'nav.center': 'center',
  'nav.half-down': 'half-down',
  'nav.half-up': 'half-up',
  'nav.page-down': 'page-down',
  'nav.page-up': 'page-up',
} as const satisfies Partial<Record<KeyAction, Motion>>;

const ACTIONS = Object.keys(MOTIONS) as (keyof typeof MOTIONS)[];

/**
 * Reads Vim motions from keydowns, as the keymap binds them (j, k, h, l, gg, G, zz and Ctrl+D/U/F/B
 * by default), with a count like 5j or 42G. `pending` means the key starts a motion, so the caller
 * keeps it from doing anything else.
 */
export const createMotionReader = () => {
  let count = '';
  const read = createKeyReader(ACTIONS);

  const motion = (press: KeyPress): MotionKey | 'pending' | undefined => {
    if (isModifierOnly(press)) return undefined;

    const plain = !press.ctrlKey && !press.metaKey && !press.altKey;

    if (plain && (/^[1-9]$/.test(press.key) || (count && press.key === '0'))) {
      count += press.key;

      return 'pending';
    }

    const action = read(press);

    if (action === 'pending') return 'pending';

    const motion = action && MOTIONS[action];
    const result = motion && (count ? { motion, count: Number(count) } : { motion });

    count = '';

    return result;
  };

  return Object.assign(motion, {
    reset: () => {
      count = '';
      read.reset();
    },
  });
};

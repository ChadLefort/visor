import type { Hint } from '../window/Hints';

export type Editor = {
  label: string;
  tip: string;
  placeholder: string;
  blank?: boolean;
  verb?: string;
  keys?: readonly Hint[];
  locked?: boolean;
  save: (text: string) => boolean;
};

export const pressKey = (keys: readonly Hint[], key: string) => {
  const named = key === 'escape' ? 'esc' : key;
  const pressed = keys.find((each) => each.key === named);

  pressed?.run?.();

  return pressed !== undefined;
};

export const GONE_EDITOR: Editor = {
  label: 'This is no longer proposed',
  tip: 'Copy what you need, then press Ctrl-C.',
  placeholder: '',
  save: () => false,
};

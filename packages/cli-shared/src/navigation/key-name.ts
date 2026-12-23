import type { KeyEvent } from '@opentui/core';

export type KeyHandler = (event: KeyEvent) => boolean;

export const keyName = ({ name, ctrl, meta, shift }: KeyEvent) => {
  const letter = name.length === 1;

  return [
    ...(ctrl ? ['ctrl'] : []),
    ...(meta ? ['alt'] : []),
    ...(shift && !letter ? ['shift'] : []),
    shift && letter ? name.toUpperCase() : name,
  ].join('+');
};

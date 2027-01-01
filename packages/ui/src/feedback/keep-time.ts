import { LOADING_RING } from '@visor/brand/loading-ring';
import { cssVars } from '@visor/shared/appearance/css-vars';
import type { AnimationEvent } from 'react';

export const spinBeat = cssVars({ '--spin-beat': `${LOADING_RING.beatMs}ms` });

// oxlint-disable-next-line visor/comments -- an animation starts when its element appears; counted from the page's own start instead, every ring stands at the same angle
export const keepTime = ({ currentTarget }: AnimationEvent) => {
  for (const animation of currentTarget.getAnimations({ subtree: true })) animation.startTime = 0;
};

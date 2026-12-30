import type { AnimationEvent } from 'react';

// oxlint-disable-next-line visor/comments -- an animation starts when its element appears; counted from the page's own start instead, every ring stands at the same angle
export const keepTime = ({ currentTarget }: AnimationEvent) => {
  for (const animation of currentTarget.getAnimations({ subtree: true })) animation.startTime = 0;
};

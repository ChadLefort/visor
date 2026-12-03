import { STARTUP_MARK_SIZE } from '@visor/brand/mascot';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { useEffect, useState } from 'react';

import { launchIntroCss } from './launch-intro';

export const LaunchIntro = () => {
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (done) return;

    const skip = () => setDone(true);

    addEventListener('keydown', skip, { once: true });

    return () => removeEventListener('keydown', skip);
  }, [done]);

  if (done) return null;

  return (
    <div
      className="launch-intro"
      aria-hidden="true"
      ref={(node) => {
        if (node && getComputedStyle(node).display === 'none') setDone(true);
      }}
      onPointerDown={() => setDone(true)}
      onAnimationEnd={({ animationName }) => {
        if (animationName === 'launch-intro-out') setDone(true);
      }}
    >
      <style>{launchIntroCss}</style>
      <MascotMark size={STARTUP_MARK_SIZE} />
    </div>
  );
};

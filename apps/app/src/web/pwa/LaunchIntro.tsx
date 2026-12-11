import { STARTUP_MARK_SIZE } from '@visor/brand/mascot';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { useEffect, useRef, useState } from 'react';

import { launchIntroCss } from './launch-intro';

export const LaunchIntro = () => {
  const [done, setDone] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (done) return;

    if (rootRef.current && getComputedStyle(rootRef.current).display === 'none') {
      setDone(true);

      return;
    }

    const skip = () => setDone(true);

    addEventListener('keydown', skip, { once: true });

    return () => removeEventListener('keydown', skip);
  }, [done]);

  if (done) return null;

  return (
    <div
      ref={rootRef}
      className="launch-intro"
      aria-hidden="true"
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

import { SplashEye } from '@visor/ui/marks/SplashEye';
import { useEffect, useRef, useState } from 'react';

import { CoverDots } from '~/web/window-dots/PageDots';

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
      <CoverDots />
      <SplashEye />
    </div>
  );
};

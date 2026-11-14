import { STARTUP_MARK_SIZE } from '@visor/brand/sentinel';
import { SentinelMark } from '@visor/ui/SentinelMark';
import { useEffect, useState } from 'react';

import { launchIntroCss } from './launch-intro';

/**
 * Sentinel's launch intro over the app as it loads: it shows whole on the launch image's panel, its
 * eye flickers on and looks around once, then it fades to the app. A tap or any key skips it. Where
 * it doesn't play, like a browser tab or with reduced motion, it's hidden and goes once hydrated.
 */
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
      <SentinelMark size={STARTUP_MARK_SIZE} />
    </div>
  );
};

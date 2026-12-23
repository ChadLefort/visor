import { GLOW_DOT } from '@visor/brand/dither/glow';
import { STILL_HALO, stillHaloPaths } from '@visor/brand/dither/still-eye';
import { useLayoutEffect, useRef } from 'react';
import type { FC } from 'react';

import { showSplashEye } from './eye-handoff';
import { StillDots } from './StillDots';
import { StillEye } from './StillEye';

type SplashEyeProps = { className?: string };

export const SplashEye: FC<SplashEyeProps> = ({ className }) => {
  const eye = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    if (eye.current?.checkVisibility({ visibilityProperty: true })) {
      return showSplashEye(eye.current);
    }
  }, []);

  return (
    <span ref={eye} className={className ? `splash-eye ${className}` : 'splash-eye'}>
      <svg
        className="mascot-glow"
        width={STILL_HALO.columns * GLOW_DOT}
        height={STILL_HALO.rows * GLOW_DOT}
        style={{ bottom: -STILL_HALO.below }}
        shapeRendering="crispEdges"
        focusable="false"
        aria-hidden="true"
      >
        <StillDots paths={stillHaloPaths()} />
      </svg>
      <StillEye />
    </span>
  );
};

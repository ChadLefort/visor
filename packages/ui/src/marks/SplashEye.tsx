import { GLOW_DOT } from '@visor/brand/dither/glow';
import eye from '@visor/brand/dither/still-eye.json';
import { useLayoutEffect, useRef } from 'react';
import type { FC } from 'react';

import { showSplashEye } from './eye-handoff';
import { StillDots } from './StillDots';
import { StillEye } from './StillEye';

const { halo } = eye;

type SplashEyeProps = { className?: string };

export const SplashEye: FC<SplashEyeProps> = ({ className }) => {
  const splash = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    if (splash.current?.checkVisibility({ visibilityProperty: true })) {
      return showSplashEye(splash.current);
    }
  }, []);

  return (
    <span ref={splash} className={className ? `splash-eye ${className}` : 'splash-eye'}>
      <svg
        className="mascot-glow"
        width={halo.columns * GLOW_DOT}
        height={halo.rows * GLOW_DOT}
        style={{ bottom: -halo.below }}
        shapeRendering="crispEdges"
        focusable="false"
        aria-hidden="true"
      >
        <StillDots paths={halo.paths} />
      </svg>
      <StillEye />
    </span>
  );
};

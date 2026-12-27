import { useLayoutEffect, useRef } from 'react';
import type { FC } from 'react';

import { showSplashEye } from './eye-handoff';
import { StillEye } from './StillEye';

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
      <StillEye />
    </span>
  );
};

import { ditherEye } from '@visor/ui/dither/dither-eye';
import { useEffect, useRef } from 'react';

import { useStill } from '../motion/useStill';

export const DitherEye = ({ cells }: { cells: number }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const still = useStill();

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    const eye = ditherEye(canvas, { cells, scanned: true });
    let sleep: (() => void) | undefined;

    const observer = new IntersectionObserver((entries) => {
      sleep?.();
      sleep = entries.at(-1)?.isIntersecting && !still ? eye.wake() : undefined;
    });

    observer.observe(canvas);

    return () => {
      observer.disconnect();
      sleep?.();
      eye.stop();
    };
  }, [cells, still]);

  return (
    <canvas ref={ref} className="dither-eye" width={cells} height={cells} aria-hidden="true" />
  );
};

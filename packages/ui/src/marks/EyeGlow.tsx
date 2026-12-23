import { eyeHalo, GLOW_DOT } from '@visor/brand/dither/glow';
import { useEffect, useRef } from 'react';
import type { FC } from 'react';

import { paintGlow } from '../dither/paint-glow';
import { onThemePainted } from '../themes/cache';

export const EyeGlow: FC<{ size: number }> = ({ size }) => {
  const glow = useRef<HTMLCanvasElement>(null);
  const { columns, rows, below, at } = eyeHalo(size);

  useEffect(() => {
    const canvas = glow.current;

    if (!canvas) return;

    const draw = () => paintGlow(canvas, at);

    draw();

    return onThemePainted(draw);
  }, [at]);

  return (
    <canvas
      ref={glow}
      className="mascot-glow"
      width={columns}
      height={rows}
      style={{ bottom: -below, width: columns * GLOW_DOT }}
    />
  );
};

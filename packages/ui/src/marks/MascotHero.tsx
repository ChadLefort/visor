import { haloAt } from '@visor/brand/dither/glow';
import { PERK } from '@visor/brand/mascot-life';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useEffect, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';

import { ditherEye } from '../dither/dither-eye';
import { eyeLook } from '../dither/eye-look';
import type { EyeLook } from '../dither/eye-look';
import { paintGlow } from '../dither/paint-glow';
import { onThemePainted } from '../themes/cache';
import { whileAwake } from './awake';

const EYE_DOT = 2;

const GLOW = { dot: 3, reach: 3.3, below: 16, fade: 5 };

const glowSize = (size: number) => ({
  columns: Math.ceil((size * GLOW.reach) / GLOW.dot),
  rows: Math.ceil((size * (GLOW.reach + 1)) / 2 / GLOW.dot + GLOW.below / GLOW.dot),
});

const drawGlow = (canvas: HTMLCanvasElement, size: number) => {
  const radius = size / 2 / GLOW.dot;

  const eye = {
    x: canvas.width / 2 - 0.5,
    y: canvas.height - GLOW.below / GLOW.dot - radius - 0.5,
    radius,
    span: radius * GLOW.reach,
  };

  paintGlow(canvas, (x, y) => haloAt(x, y, eye, Math.min(1, (canvas.height - y) / GLOW.fade)));
};

type Perk = { hero: RefObject<HTMLSpanElement | null>; look: EyeLook; perked: boolean };

const usePerk = ({ hero, look, perked }: Perk, size: number) => {
  const was = useRef(perked);

  useEffect(() => {
    const element = hero.current;
    const rising = perked && !was.current;

    was.current = perked;

    if (!rising || element?.getAttribute('data-awake') !== 'true') return;

    const lift = `0 ${-Math.round(size * PERK.hop)}px`;
    const total = PERK.upMs + PERK.settleMs;

    element.querySelector('.mascot-hop')?.animate(
      [
        { translate: '0 0', easing: 'cubic-bezier(0.34, 1.8, 0.64, 1)' },
        { translate: lift, offset: PERK.riseMs / total },
        {
          translate: lift,
          offset: PERK.upMs / total,
          easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
        },
        { translate: '0 0', offset: (PERK.upMs + PERK.fallMs) / total },
        { translate: '0 0' },
      ],
      total,
    );
    look.look(...PERK.look);

    const calm = () => look.look(0, 0);
    const settle = setTimeout(calm, total);

    return () => {
      clearTimeout(settle);
      calm();
    };
  }, [hero, look, perked, size]);
};

type MascotHeroProps = {
  size: number;
  look?: EyeLook;
  perked?: boolean;
  className?: string;
};

export const MascotHero: FC<MascotHeroProps> = ({ size, look, perked = false, className }) => {
  const hero = useRef<HTMLSpanElement>(null);
  const eye = useRef<HTMLCanvasElement>(null);
  const glow = useRef<HTMLCanvasElement>(null);
  const [ownLook] = useState(eyeLook);
  const looking = look ?? ownLook;
  const cells = Math.round(size / EYE_DOT);
  const { columns, rows } = glowSize(size);

  usePerk({ hero, look: looking, perked }, size);

  useEffect(() => {
    if (!hero.current || !eye.current) return;

    const drawn = ditherEye(eye.current, { cells, told: looking.gaze });
    const sleep = whileAwake(hero.current, drawn.wake);

    return () => {
      sleep();
      drawn.stop();
    };
  }, [cells, looking]);

  useEffect(() => {
    const canvas = glow.current;

    if (!canvas) return;

    const draw = () => drawGlow(canvas, size);

    draw();

    return onThemePainted(draw);
  }, [size]);

  return (
    <span
      ref={hero}
      className={className ? `mascot-hero ${className}` : 'mascot-hero'}
      style={cssVars({
        '--glow-across': `${columns * GLOW.dot}px`,
        '--glow-below': `${GLOW.below}px`,
      })}
      aria-hidden="true"
    >
      <span className="mascot-glow">
        <canvas
          ref={glow}
          width={columns}
          height={rows}
          style={{ width: columns * GLOW.dot, height: rows * GLOW.dot }}
        />
      </span>
      <span className="mascot-hop">
        <canvas
          ref={eye}
          className="dither-eye"
          width={cells}
          height={cells}
          style={{ width: size, height: size }}
        />
      </span>
    </span>
  );
};

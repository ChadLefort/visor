import { BREATH, FLOAT, HALO, PERK } from '@visor/brand/mascot-life';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { useEffect, useRef } from 'react';
import type { FC, RefObject } from 'react';

import { whileAwake } from './awake';
import { LiveMascot } from './LiveMascot';
import { eyeOf } from './mascot-eye';
import { cancelAll, dilate } from './mascot-life';

const turn = (looks: number) =>
  Array.from({ length: looks }, (_, look) => (2 * Math.PI * look) / looks);

const floatFrames = (size: number) =>
  turn(600)
    .map((angle, look) => ({
      rise: Math.round((0.5 - 0.5 * Math.cos(angle)) * FLOAT.rise * size),
      offset: look / 600,
    }))
    .filter(({ rise }, look, all) => look === 0 || rise !== all[look - 1]?.rise)
    .map(({ rise, offset }) => ({
      transform: `translateY(${-rise}px)`,
      offset,
      easing: 'step-end',
    }));

const breathFrames = () =>
  [...turn(36), 2 * Math.PI].map((angle) => {
    const swell = 0.5 + 0.5 * Math.sin(angle);
    const [faint, bright] = BREATH.opacity;

    return { scale: String(1 + swell * BREATH.swell), opacity: faint + swell * (bright - faint) };
  });

const halo = (size: number) =>
  cssVars({
    '--halo-across': `${size * HALO.across}px`,
    '--halo-below': `${size * HALO.below}px`,
    '--halo-fill': `radial-gradient(circle farthest-corner, ${HALO.stops
      .map(([alpha, at]) => `color-mix(in srgb, var(--accent) ${alpha}%, transparent) ${at}%`)
      .join(', ')})`,
  });

const usePerk = (hero: RefObject<HTMLSpanElement | null>, perked: boolean, size: number) => {
  const was = useRef(perked);

  useEffect(() => {
    const element = hero.current;
    const rising = perked && !was.current;

    was.current = perked;

    if (!rising || element?.getAttribute('data-awake') !== 'true') return;

    const mark = element.querySelector('svg');
    const eye = eyeOf(() => element.querySelector('.mascot-pupil'));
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
    eye.look(...PERK.look);

    if (mark) dilate(mark, true);

    const calm = () => {
      if (mark) dilate(mark, false);

      eye.look(0, 0);
    };

    const settle = setTimeout(calm, total);

    return () => {
      clearTimeout(settle);
      calm();
    };
  }, [hero, perked, size]);
};

type MascotHeroProps = {
  size: number;
  perked?: boolean;
  className?: string;
};

export const MascotHero: FC<MascotHeroProps> = ({ size, perked = false, className }) => {
  const hero = useRef<HTMLSpanElement>(null);

  usePerk(hero, perked, size);

  useEffect(() => {
    const element = hero.current;

    const float = element?.querySelector('.mascot-hop')?.animate(floatFrames(size), {
      duration: FLOAT.periodMs,
      iterations: Infinity,
    });

    const breath = element?.querySelector('.mascot-halo')?.animate(breathFrames(), {
      duration: BREATH.periodMs,
      iterations: Infinity,
    });

    float?.pause();
    breath?.pause();

    if (!element) return;

    const stop = whileAwake(element, () => {
      float?.play();
      breath?.play();

      return () => {
        float?.pause();
        breath?.pause();
      };
    });

    return () => {
      stop();
      cancelAll([float, breath]);
    };
  }, [size]);

  return (
    <span
      ref={hero}
      className={className ? `mascot-hero ${className}` : 'mascot-hero'}
      style={halo(size)}
    >
      <span className="mascot-halo" />
      <span className="mascot-hop">
        <LiveMascot size={size} />
      </span>
    </span>
  );
};

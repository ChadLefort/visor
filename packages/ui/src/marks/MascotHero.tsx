import { haloAt } from '@visor/brand/dither/glow';
import { PERK } from '@visor/brand/mascot-life';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';

import { ditherEye } from '../dither/dither-eye';
import { eyeLook } from '../dither/eye-look';
import type { EyeLook } from '../dither/eye-look';
import { paintGlow } from '../dither/paint-glow';
import { onThemePainted } from '../themes/cache';
import { whileAwake } from './awake';

const EYE_DOT = 2;

const GLOW = { dot: 3, reach: 3.3, below: 16, fade: 5 };

const drawGlow = (canvas: HTMLCanvasElement, size: number) => {
  const radius = size / 2 / GLOW.dot;

  canvas.width = Math.ceil((size * GLOW.reach) / GLOW.dot);
  canvas.height = Math.ceil((size * (GLOW.reach + 1)) / 2 / GLOW.dot + GLOW.below / GLOW.dot);
  canvas.style.width = `${canvas.width * GLOW.dot}px`;

  const eye = {
    x: canvas.width / 2 - 0.5,
    y: canvas.height - GLOW.below / GLOW.dot - radius - 0.5,
    radius,
    span: radius * GLOW.reach,
  };

  paintGlow(canvas, (x, y) => haloAt(x, y, eye, Math.min(1, (canvas.height - y) / GLOW.fade)));
};

type Perk = { hero: RefObject<HTMLSpanElement | null>; look: EyeLook; perked: boolean };

const usePerk = ({ hero, look, perked }: Perk) => {
  const was = useRef(perked);

  useEffect(() => {
    const element = hero.current;
    const rising = perked && !was.current;

    was.current = perked;

    const hop = element?.querySelector<HTMLElement>('.mascot-hop');

    if (!rising || element?.getAttribute('data-awake') !== 'true' || !hop) return;

    const lift = `0 ${-Math.round(hop.clientWidth * PERK.hop)}px`;
    const total = PERK.upMs + PERK.settleMs;

    hop.animate(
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
  }, [hero, look, perked]);
};

const useSize = (box: RefObject<HTMLSpanElement | null>) => {
  const [size, setSize] = useState(0);

  useLayoutEffect(() => {
    const element = box.current;

    if (!element) return;

    const measure = () => setSize(element.clientWidth);
    const watcher = new ResizeObserver(measure);

    measure();
    watcher.observe(element);

    return () => watcher.disconnect();
  }, [box]);

  return size;
};

type MascotHeroProps = {
  glows?: boolean;
  look?: EyeLook;
  perked?: boolean;
  className?: string;
};

export const MascotHero: FC<MascotHeroProps> = ({
  glows = true,
  look,
  perked = false,
  className,
}) => {
  const hero = useRef<HTMLSpanElement>(null);
  const eye = useRef<HTMLCanvasElement>(null);
  const stand = useRef<HTMLSpanElement>(null);
  const glow = useRef<HTMLCanvasElement>(null);
  const [ownLook] = useState(eyeLook);
  const looking = look ?? ownLook;
  const size = useSize(stand);
  const cells = Math.round(size / EYE_DOT);

  usePerk({ hero, look: looking, perked });

  useEffect(() => {
    if (!hero.current || !eye.current || !cells) return;

    const drawn = ditherEye(eye.current, { cells, told: looking.gaze });
    const sleep = whileAwake(hero.current, drawn.wake);

    return () => {
      sleep();
      drawn.stop();
    };
  }, [cells, looking]);

  useEffect(() => {
    const canvas = glow.current;

    if (!canvas || !size) return;

    const draw = () => drawGlow(canvas, size);

    draw();

    return onThemePainted(draw);
  }, [glows, size]);

  return (
    <span
      ref={hero}
      className={className ? `mascot-hero ${className}` : 'mascot-hero'}
      aria-hidden="true"
    >
      <span ref={stand} className="mascot-stand">
        {glows && <canvas ref={glow} className="mascot-glow" style={{ bottom: -GLOW.below }} />}
        <span className="mascot-hop">
          <canvas ref={eye} className="dither-eye" width={cells} height={cells} />
        </span>
      </span>
    </span>
  );
};

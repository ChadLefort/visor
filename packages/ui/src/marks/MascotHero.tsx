import { EYE_DOT } from '@visor/brand/dither/still-eye';
import { PERK } from '@visor/brand/mascot-life';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';

import { ditherEye } from '../dither/dither-eye';
import { eyeLook } from '../dither/eye-look';
import type { EyeLook } from '../dither/eye-look';
import { useDots } from '../themes/dots';
import { whileAwake } from './awake';
import { flyFromSplash } from './eye-handoff';
import { EyeGlow } from './EyeGlow';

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
  look?: EyeLook;
  perked?: boolean;
  className?: string;
};

export const MascotHero: FC<MascotHeroProps> = ({ look, perked = false, className }) => {
  const hero = useRef<HTMLSpanElement>(null);
  const eye = useRef<HTMLCanvasElement>(null);
  const stand = useRef<HTMLSpanElement>(null);
  const [ownLook] = useState(eyeLook);
  const looking = look ?? ownLook;
  const size = useSize(stand);
  const dots = useDots();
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

  useLayoutEffect(() => {
    if (stand.current) flyFromSplash(stand.current);
  }, []);

  return (
    <span
      ref={hero}
      className={className ? `mascot-hero ${className}` : 'mascot-hero'}
      aria-hidden="true"
    >
      <span ref={stand} className="mascot-stand">
        {dots && size > 0 && <EyeGlow size={size} />}
        <span className="mascot-hop">
          <canvas ref={eye} className="dither-eye" width={cells} height={cells} />
        </span>
      </span>
    </span>
  );
};

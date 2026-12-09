import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { useRef, useState } from 'react';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';

import catppuccin from '../media/theme-catppuccin-latte.webp';
import dracula from '../media/theme-dracula.webp';
import githubLight from '../media/theme-github-light.webp';
import oneDark from '../media/theme-one-dark.webp';
import tokyoNight from '../media/theme-tokyo-night.webp';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { THEME_SHOTS } from './theme-shots';

const SHOTS: Record<(typeof THEME_SHOTS)[number], typeof oneDark> = {
  'one-dark': oneDark,
  'tokyo-night': tokyoNight,
  'github-light': githubLight,
  dracula,
  'catppuccin-latte': catppuccin,
};

const THEMES = THEME_SHOTS.map((id) => ({
  id,
  src: SHOTS[id],
  name: BUILT_IN_THEMES.find((theme) => theme.id === id)?.name ?? id,
}));

const HOLD = 2.6;

export const Themes = () => {
  const ref = useRef<HTMLElement>(null);
  const [picked, setPicked] = useState<string>();
  const t = useClock(useActive(ref) && !picked, HOLD * THEMES.length, 0);
  const current = picked ?? THEMES[Math.floor(t / HOLD) % THEMES.length]?.id;

  return (
    <section ref={ref} id="themes" className="band band-dark themes" aria-labelledby="themes-title">
      <div className="themes-copy">
        <h2 id="themes-title" className="display">
          Pick a theme
        </h2>
        <p className="lede">
          A theme colors every panel, the terminal and the editor. Visor comes with{' '}
          {BUILT_IN_THEMES.length}, and you can make your own.
        </p>
        <ToggleButtonGroup
          className="theme-chips"
          aria-label="Theme"
          selectionMode="single"
          disallowEmptySelection
          selectedKeys={current ? [current] : []}
          onSelectionChange={(keys) => setPicked([...keys][0]?.toString())}
        >
          {THEMES.map((theme) => (
            <ToggleButton key={theme.id} id={theme.id} className="theme-chip">
              {theme.name}
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </div>
      <div className="theme-stage">
        {THEMES.map((theme) => (
          <img
            key={theme.id}
            src={theme.src.src}
            alt={theme.id === current ? `Visor in the ${theme.name} theme` : ''}
            className={theme.id === current ? 'shown' : ''}
            loading="lazy"
            width={1600}
            height={1000}
          />
        ))}
      </div>
    </section>
  );
};

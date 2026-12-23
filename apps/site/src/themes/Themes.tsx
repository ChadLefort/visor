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
import { Section } from '../section/Section';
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
    <Section
      ref={ref}
      id="themes"
      name="themes"
      field="glow"
      words={`one theme colors every panel, the terminal and the editor. pick from ${BUILT_IN_THEMES.length}, or make your own.`}
    >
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
    </Section>
  );
};

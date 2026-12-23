import './panes.css';

import { useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useInView } from '../motion/useInView';
import { appShot } from '../pictures/app-shots';
import { Picture } from '../pictures/Picture';
import { Section } from '../section/Section';
import { useSiteTheme } from '../theme/useSiteTheme';
import { PANES_LOOP, PANES_REST, stepAt } from './panes-timeline';

export const Panes = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.2);
  const theme = useSiteTheme();
  const t = useClock(useActive(ref), PANES_LOOP, PANES_REST);
  const { screen, line, alt, at } = stepAt(t);

  return (
    <Section
      ref={ref}
      id="panes"
      field="glow"
      name="panes"
      words="open anything beside anything. chats, files, terminals and the browser split the window, or take a tab of their own."
    >
      <p className="part-hint" data-words>
        <TypedLine text={line} elapsed={t - at} />
      </p>
      <div className="panes-window" data-screen={screen}>
        <Picture file={appShot(screen, theme)} alt={alt} seen={seen} />
      </div>
    </Section>
  );
};

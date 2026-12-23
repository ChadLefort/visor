import '../wallpaper/wallpaper.css';
import './panes.css';

import { useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { Section } from '../section/Section';
import { MacWindow } from './MacWindow';
import { lineAt, PANES_LOOP, PANES_REST, panesStepAt } from './panes-timeline';

export const Panes = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), PANES_LOOP, PANES_REST);
  const { line, elapsed } = lineAt(t);

  return (
    <Section
      ref={ref}
      id="panes"
      name="panes"
      words="open anything beside anything. chats, files, terminals and the browser split the window, or take a tab of their own."
    >
      <p className="part-hint">
        <TypedLine text={line} elapsed={elapsed} />
      </p>
      <div className="wallpaper panes-stage">
        <MacWindow step={panesStepAt(t).step} />
      </div>
    </Section>
  );
};

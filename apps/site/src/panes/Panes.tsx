import '../wallpaper/wallpaper.css';
import './panes.css';

import { useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { MacWindow } from './MacWindow';
import { lineAt, PANES_LOOP, PANES_REST, panesStepAt } from './panes-timeline';

export const Panes = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), PANES_LOOP, PANES_REST);
  const { line, elapsed } = lineAt(t);

  return (
    <section ref={ref} id="panes" className="panes" aria-labelledby="panes-title">
      <div className="panes-copy">
        <h2 id="panes-title" className="display">
          Work with your agents side by side
        </h2>
        <p className="factory-caption">
          <TypedLine text={line} elapsed={elapsed} />
        </p>
        <p className="visually-hidden">
          Chats, files, terminals and the browser open as panes. Drag one in to split the window, or
          give it a tab of its own.
        </p>
      </div>
      <div className="wallpaper panes-stage">
        <MacWindow step={panesStepAt(t).step} />
      </div>
    </section>
  );
};

import './panes.css';

import { useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useInView } from '../motion/useInView';
import { appShot } from '../pictures/app-shots';
import { Recording } from '../recordings/Recording';
import { recording } from '../recordings/recordings';
import { usePlayhead } from '../recordings/usePlayhead';
import { Section } from '../section/Section';
import { useSiteTheme } from '../theme/useSiteTheme';
import { closeAt, lineAt, PANES_REST } from './panes-timeline';

const ALT =
  'A ticket goes from the board to a merged pull request in one Visor window, through a chat, a browser, a terminal and a Rex session in panes and tabs';

export const Panes = () => {
  const ref = useRef<HTMLElement>(null);
  const { second, setSecond, resting, setFailed } = usePlayhead(PANES_REST);
  const seen = useInView(ref, 0.2);
  const active = useActive(ref);
  const theme = useSiteTheme();
  const { line, at } = lineAt(second);

  return (
    <Section
      ref={ref}
      id="panes"
      name="panes"
      words="open anything beside anything. chats, files, terminals and the browser split the window, or take a tab of their own. split, move and resize it all with your keyboard or your mouse."
    >
      <p className="part-hint" data-words>
        <TypedLine text={line} elapsed={second - at} />
      </p>
      <div className="panes-window" data-close={closeAt(second)}>
        <Recording
          src={recording('panes', theme)}
          file={appShot('pick', theme)}
          alt={ALT}
          seen={seen}
          playing={active}
          resting={resting}
          onTime={setSecond}
          onFail={setFailed}
        />
      </div>
    </Section>
  );
};

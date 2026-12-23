import './phone.css';

import { useRef, useState } from 'react';

import { typingTime } from '../motion/typed';
import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useInView } from '../motion/useInView';
import { appShot } from '../pictures/app-shots';
import { Recording } from '../recordings/Recording';
import { recording } from '../recordings/recordings';
import { usePlayhead } from '../recordings/usePlayhead';
import { Section } from '../section/Section';
import { useSiteTheme } from '../theme/useSiteTheme';

const HANDSETS = [
  {
    clip: 'phone-needs',
    still: 'needs',
    line: 'It buzzes when an agent needs you',
    alt: 'Everything that needs you, on an iPhone, and one of them answered',
  },
  {
    clip: 'phone-talk',
    still: 'answer',
    line: 'Answer from wherever you are',
    alt: 'An agent asks a question with choices, and goes on once one is picked',
  },
  {
    clip: 'phone-diff',
    still: 'diff',
    line: 'Read what it changed before you merge',
    alt: "A pull request's changes with a comment",
  },
] as const;

export const Phone = () => {
  const ref = useRef<HTMLElement>(null);
  const [turn, setTurn] = useState(0);
  const seen = useInView(ref, 0.3);
  const active = useActive(ref);
  const theme = useSiteTheme();
  const { line } = HANDSETS[turn] ?? HANDSETS[0];
  const { second, setSecond, resting, setFailed } = usePlayhead(typingTime(line));

  const next = () => {
    setTurn((turn + 1) % HANDSETS.length);
    setSecond(0);
  };

  return (
    <Section
      ref={ref}
      id="iphone"
      field="glow"
      name="iphone"
      words="the same chats, in your pocket. hands full? talk to it. testflight soon."
    >
      <p className="part-hint" data-words>
        <TypedLine text={line} elapsed={second} />
      </p>
      <div className="phone-stage">
        {HANDSETS.map(({ clip, still, alt }, index) => {
          const now = index === turn;

          return (
            <div key={clip} className="handset" data-now={now}>
              <Recording
                src={recording(clip, theme)}
                file={appShot(still, theme)}
                alt={alt}
                seen={seen}
                playing={active && now}
                lit={now}
                resting={resting}
                {...(now ? { onTime: setSecond } : {})}
                onEnd={next}
                onFail={setFailed}
              />
            </div>
          );
        })}
      </div>
    </Section>
  );
};

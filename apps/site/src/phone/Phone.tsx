import './phone.css';

import { useRef } from 'react';

import { TypedLine } from '../motion/TypedLine';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useInView } from '../motion/useInView';
import { appShot } from '../pictures/app-shots';
import { Picture } from '../pictures/Picture';
import { Section } from '../section/Section';
import { useSiteTheme } from '../theme/useSiteTheme';
import { PHONE_LOOP, PHONE_REST, phoneAt } from './phone-timeline';

const TALK = {
  question: 'An agent asks a question with choices',
  answer: 'The draft that followed your answer',
};

export const Phone = () => {
  const ref = useRef<HTMLElement>(null);
  const t = useClock(useActive(ref), PHONE_LOOP, PHONE_REST);
  const { handset, line, elapsed, talk } = phoneAt(t);
  const seen = useInView(ref, 0.3);
  const theme = useSiteTheme();

  const phones = [
    { id: 'needs', screen: 'needs', alt: 'Everything that needs you, on an iPhone' },
    { id: 'talk', screen: talk, alt: TALK[talk] },
    { id: 'diff', screen: 'diff', alt: "A pull request's changes with a comment" },
  ] as const;

  return (
    <Section
      ref={ref}
      id="iphone"
      field="glow"
      name="iphone"
      words="the same chats, in your pocket. hands full? talk to it. testflight soon."
    >
      <p className="part-hint" data-words>
        <TypedLine text={line} elapsed={elapsed} />
      </p>
      <div className="phone-stage">
        {phones.map(({ id, screen, alt }) => (
          <div key={id} className="handset" data-now={id === handset}>
            <Picture file={appShot(screen, theme)} alt={alt} seen={seen} lit={id === handset} />
          </div>
        ))}
      </div>
    </Section>
  );
};

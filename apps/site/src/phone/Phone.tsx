import './phone.css';

import { useRef } from 'react';

import answer from '../media/phone-answer.webp';
import diff from '../media/phone-diff.webp';
import needs from '../media/phone-needs.webp';
import question from '../media/phone-question.webp';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useInView } from '../motion/useInView';
import { edgeOf } from '../pictures/edge';
import { Picture } from '../pictures/Picture';
import { Section } from '../section/Section';
import { answeredAt, PHONE_LOOP, PHONE_REST } from './phone-timeline';

const NEEDS = [{ id: 'needs', alt: 'Everything that needs you, on an iPhone', file: needs }];
const DIFF = [{ id: 'diff', alt: "A pull request's changes with a comment", file: diff }];

const TALK = [
  { id: 'question', alt: 'An agent asks a question with choices', file: question },
  { id: 'answer', alt: 'The draft that followed your answer', file: answer },
];

const METAL = edgeOf({ corner: 14, bezel: true });

export const Phone = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.3);
  const answered = answeredAt(useClock(useActive(ref), PHONE_LOOP, PHONE_REST));

  return (
    <Section
      ref={ref}
      id="iphone"
      name="iphone"
      words="keep them by your side. answer an agent, read what it changed or start something new. hands full? talk to it. testflight soon."
    >
      <div className="phone-stage">
        <div className="handset handset-left">
          <Picture shots={NEEDS} shown="needs" seen={seen} edge={METAL} />
        </div>
        <div className="handset">
          <Picture shots={TALK} shown={answered ? 'answer' : 'question'} seen={seen} edge={METAL} />
        </div>
        <div className="handset handset-right">
          <Picture shots={DIFF} shown="diff" seen={seen} edge={METAL} />
        </div>
      </div>
    </Section>
  );
};

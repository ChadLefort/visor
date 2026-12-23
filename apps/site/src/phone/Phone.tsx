import './phone.css';

import { useRef } from 'react';

import answer from '../media/phone-answer.webp';
import diff from '../media/phone-diff.webp';
import needs from '../media/phone-needs.webp';
import question from '../media/phone-question.webp';
import { useActive } from '../motion/useActive';
import { useClock } from '../motion/useClock';
import { useInView } from '../motion/useInView';
import { Section } from '../section/Section';
import { answeredAt, PHONE_LOOP, PHONE_REST } from './phone-timeline';

const Screen = ({
  shot,
  alt,
  shown = true,
}: {
  shot: ImageMetadata;
  alt: string;
  shown?: boolean;
}) => (
  <img
    className={shown ? 'shown' : ''}
    src={shot.src}
    alt={shown ? alt : ''}
    loading="lazy"
    width={shot.width}
    height={shot.height}
  />
);

export const Phone = () => {
  const ref = useRef<HTMLElement>(null);
  const seen = useInView(ref, 0.2);
  const answered = answeredAt(useClock(useActive(ref), PHONE_LOOP, PHONE_REST));

  return (
    <Section
      ref={ref}
      id="iphone"
      field="waves"
      name="iphone"
      words="keep them by your side. answer an agent, read what it changed or start something new. hands full? talk to it. testflight soon."
      className={`phone${seen ? ' in' : ''}`}
    >
      <div className="phone-stage">
        <div className="handset handset-left">
          <Screen shot={needs} alt="Everything that needs you, on an iPhone" />
        </div>
        <div className="handset">
          <Screen shot={question} alt="An agent asks a question with choices" shown={!answered} />
          <Screen shot={answer} alt="The draft that followed your answer" shown={answered} />
        </div>
        <div className="handset handset-right">
          <Screen shot={diff} alt="A pull request's changes with a comment" />
        </div>
      </div>
    </Section>
  );
};

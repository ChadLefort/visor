import './welcome.css';

import { useRef } from 'react';

import { DitherEye } from '../dither/DitherEye';
import { Glow } from '../dither/Glow';
import { PauseMotion } from '../motion/PauseMotion';

export const Welcome = ({
  title,
  tagline,
  actions,
}: {
  title: string;
  tagline: string | undefined;
  actions: { href: string; text: string }[];
}) => {
  const eye = useRef<HTMLDivElement>(null);

  return (
    <div className="welcome">
      <Glow from={eye} />
      <div ref={eye} className="welcome-eye">
        <DitherEye cells={132} scanned />
      </div>
      <div className="welcome-copy">
        <h1 id="_top">{title}</h1>
        <p>{tagline}</p>
        <div className="welcome-links">
          {actions.map(({ href, text }, index) => (
            <a key={href} className={index ? '' : 'button button-primary'} href={href}>
              {text}
              {index ? ' ↗' : ''}
            </a>
          ))}
          <PauseMotion />
        </div>
      </div>
    </div>
  );
};

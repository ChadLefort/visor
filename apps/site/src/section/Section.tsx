import './section.css';

import type { ReactNode, Ref } from 'react';

import { Backdrop } from '../dither/Backdrop';

export const Section = ({
  id,
  name,
  words,
  className = '',
  ref,
  children,
}: {
  id: string;
  name: string;
  words?: string;
  className?: string;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}) => (
  <section ref={ref} id={id} className={`part ${className}`} aria-labelledby={`${id}-title`}>
    <Backdrop />
    <div className="part-head">
      <h2 id={`${id}-title`}>{name}</h2>
      {words && <p data-words>{words}</p>}
    </div>
    <div className="part-scene">{children}</div>
  </section>
);

import './section.css';

import type { ReactNode, Ref } from 'react';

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
  words: string;
  className?: string;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}) => (
  <section ref={ref} id={id} className={`part ${className}`} aria-labelledby={`${id}-title`}>
    <div className="part-side">
      <h2 id={`${id}-title`}>{name}</h2>
      <p>{words}</p>
    </div>
    <div className="part-scene">{children}</div>
  </section>
);

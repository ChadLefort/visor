import './section.css';

import type { ReactNode, Ref } from 'react';

import { Backdrop } from '../dither/Backdrop';
import type { FieldName } from '../dither/fields';

export const Section = ({
  id,
  name,
  words,
  field,
  className = '',
  ref,
  children,
}: {
  id: string;
  name: string;
  words?: string;
  field?: FieldName;
  className?: string;
  ref?: Ref<HTMLElement>;
  children: ReactNode;
}) => (
  <section ref={ref} id={id} className={`part ${className}`} aria-labelledby={`${id}-title`}>
    {field && <Backdrop field={field} />}
    <div className="part-head">
      <h2 id={`${id}-title`}>{name}</h2>
      {words && <p data-words>{words}</p>}
    </div>
    <div className="part-scene">{children}</div>
  </section>
);

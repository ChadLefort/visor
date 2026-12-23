import './dither.css';

import { useEffect, useRef } from 'react';

import type { FieldName } from './fields';
import { keepField } from './keep-field';

export const Backdrop = ({ field }: { field: FieldName }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => (ref.current ? keepField(ref.current, field) : undefined), [field]);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};

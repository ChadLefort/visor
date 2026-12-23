import './dither.css';

import { useEffect, useRef } from 'react';

import { keepField } from './keep-field';

export const Backdrop = () => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => (ref.current ? keepField(ref.current) : undefined), []);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};

import { useState } from 'react';

import { mix } from './blend';
import { useHex } from './colors';

const HOVERED = 0.6;

export const useSoftFill = () => {
  const hex = useHex();

  return mix(hex.panel, hex.focusBg, HOVERED);
};

export const useHover = () => {
  const [over, setOver] = useState(false);
  const soft = useSoftFill();

  return {
    fill: over ? soft : undefined,
    onMouseOver: () => setOver(true),
    onMouseOut: () => setOver(false),
  };
};

import type { FrameEntity } from '@visor/shared/frame';

/** A switch's draw: "1.2 kW" from a thousand watts up, else as its sensor reads. */
export const powerText = ({ value, unit }: NonNullable<FrameEntity['power']>) =>
  unit === 'W' && Math.abs(value) >= 1000
    ? `${(value / 1000).toFixed(1)} kW`
    : `${Math.round(value * 10) / 10} ${unit}`;

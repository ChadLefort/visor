import type { FrameEntity } from '@visor/frame-shared/wire/frame';

export const powerText = ({ value, unit }: NonNullable<FrameEntity['power']>) =>
  unit === 'W' && Math.abs(value) >= 1000
    ? `${(value / 1000).toFixed(1)} kW`
    : `${Math.round(value * 10) / 10} ${unit}`;

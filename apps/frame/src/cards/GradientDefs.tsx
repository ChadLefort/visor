import type { ThresholdGradient } from '@visor/frame-shared/devices/graph';

export const GradientDefs = ({ id, gradient }: { id: string; gradient: ThresholdGradient }) => (
  <defs>
    <linearGradient
      id={id}
      gradientUnits="userSpaceOnUse"
      x1="0"
      y1={gradient.y1}
      x2="0"
      y2={gradient.y2}
    >
      {gradient.stops.map((stop) => (
        <stop key={stop.offset} offset={`${stop.offset}%`} stopColor={stop.color} />
      ))}
    </linearGradient>
  </defs>
);

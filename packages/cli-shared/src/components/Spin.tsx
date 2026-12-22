import { spinnerAt, useFrame } from './frames';

export const Spin = ({ color }: { color: string }) => (
  <span fg={color}>{spinnerAt(useFrame())}</span>
);

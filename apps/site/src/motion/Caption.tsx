import type { ReactNode } from 'react';

export const Caption = ({ mark, children }: { mark: string; children: ReactNode }) => (
  <p className="caption">
    <span className="marker">{mark}</span> {children}
  </p>
);

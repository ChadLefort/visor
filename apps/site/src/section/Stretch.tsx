import './section.css';

import type { ReactNode } from 'react';

import { Backdrop } from '../dither/Backdrop';

export const Stretch = ({ children }: { children: ReactNode }) => (
  <div className="stretch">
    <Backdrop field="stretch" />
    {children}
  </div>
);

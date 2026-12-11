import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

import type { SnoozeDialogProps } from './SnoozeDialogContent';

const SnoozeDialogContent = lazy(() =>
  import('./SnoozeDialogContent').then((module) => ({ default: module.SnoozeDialogContent })),
);

export const SnoozeDialog: FC<SnoozeDialogProps> = (props) => {
  const [opened, setOpened] = useState(props.isOpen);

  if (props.isOpen && !opened) setOpened(true);

  if (!opened) return null;

  return (
    <Suspense fallback={null}>
      <SnoozeDialogContent {...props} />
    </Suspense>
  );
};

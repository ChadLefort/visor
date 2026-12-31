import { lazy, Suspense } from 'react';
import type { ComponentProps, FC } from 'react';

const ChecksModal = lazy(() =>
  import('./ChecksModal').then((module) => ({ default: module.ChecksModal })),
);

export const ChecksDialog: FC<ComponentProps<typeof ChecksModal>> = (props) => (
  <Suspense fallback={null}>
    <ChecksModal {...props} />
  </Suspense>
);

import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

import type { RemoveTicketProps } from './RemoveConfirm';

const RemoveDialog = lazy(() =>
  import('./RemoveDialog').then((module) => ({ default: module.RemoveDialog })),
);

export const RemoveTicket: FC<RemoveTicketProps> = (props) => {
  const [opened, setOpened] = useState(props.isOpen);

  if (props.isOpen && !opened) setOpened(true);

  if (!opened) return null;

  return (
    <Suspense fallback={null}>
      <RemoveDialog {...props} />
    </Suspense>
  );
};

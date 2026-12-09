import { lazy, Suspense, useState } from 'react';
import type { FC } from 'react';

import type { RemoveTicketProps } from './RemoveConfirm';

// Every row and toolbar has a Remove, so its dialog loads the first time one opens.
const RemoveDialog = lazy(() =>
  import('./RemoveDialog').then((module) => ({ default: module.RemoveDialog })),
);

export const RemoveTicket: FC<RemoveTicketProps> = (props) => {
  // Once opened it stays, so it can close as it opened.
  const [opened, setOpened] = useState(props.isOpen);

  if (props.isOpen && !opened) setOpened(true);

  if (!opened) return null;

  return (
    <Suspense fallback={null}>
      <RemoveDialog {...props} />
    </Suspense>
  );
};

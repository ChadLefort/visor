import { removeTakesRuns } from '@visor/shared/chats/archive';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { FC } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';

import { RemoveConfirm } from './RemoveConfirm';
import type { RemoveTicketProps } from './RemoveConfirm';
import { RemoveWithRuns } from './RemoveWithRuns';
import { useTicketAction } from './ticket-actions';

const RemoveAlone: FC<RemoveTicketProps> = (props) => {
  const action = useTicketAction(props.ticket.key);

  return (
    <RemoveConfirm
      {...props}
      pending={action.isPending}
      error={action.error}
      reset={action.reset}
      remove={(removed) => action.mutate({ action: 'remove' }, { onSuccess: removed })}
    />
  );
};

export const RemoveDialog: FC<RemoveTicketProps> = (props) => {
  const takesRuns = useDashboardPart((dashboard) =>
    removeTakesRuns(props.ticket, conversationsOf(dashboard)),
  ).data;

  return takesRuns ? <RemoveWithRuns {...props} /> : <RemoveAlone {...props} />;
};

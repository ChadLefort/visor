import { isChat } from '@visor/shared/types';
import type { Ticket } from '@visor/shared/types';
import type { FC } from 'react';

import { removeName } from './remove-name';

type RemoveTextProps = { ticket: Ticket };

export const RemoveText: FC<RemoveTextProps> = ({ ticket }) => (
  <p>
    Visor stops and {isChat(ticket) ? `“${ticket.summary}”` : removeName(ticket)} leaves the list.
    Its artifacts are deleted. Its files, worktree and branch stay on disk
    {ticket.source === 'jira' ? ', and Jira is not changed' : ''}.
  </p>
);

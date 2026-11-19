import type { Ticket } from '@visor/shared/types';
import type { FC } from 'react';

import { useChatLinkChanges } from '@/web/ci/chat-links';
import { AddChatLink } from '@/web/ci/ChatLinks';
import { useChatPlanningLinks } from '@/web/planning/chat-planning-links';

/**
 * A chat's "+ Link" among its composer's controls, which links what its header does, so a ticket and
 * its pull requests can be linked while writing about them.
 */
export const ComposerLink: FC<{ ticket: Ticket }> = ({ ticket: reported }) => {
  const links = useChatLinkChanges(reported);
  const planning = useChatPlanningLinks(reported.key);

  return (
    <AddChatLink
      ticket={links.ticket}
      links={links}
      planning={planning}
      className="composer-link"
      placement="top start"
    />
  );
};

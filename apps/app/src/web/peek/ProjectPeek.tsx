import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { sectionItems } from '@visor/shared/sections/section-items';
import { projectSection } from '@visor/shared/sections/sections';
import type { FC } from 'react';

import { ChatStatus } from '~/web/chats/ChatStatus';
import { ProjectIcon } from '~/web/chats/projects/ProjectIcon';
import { useProjectOf } from '~/web/chats/projects/useProjectOf';
import { rowKey } from '~/web/conversation-list/row-key';
import { RowStatus } from '~/web/conversation-list/RowStatus';
import { useDashboardPart } from '~/web/data/dashboard';

import { PeekRows } from './PeekParts';

const SHOWN = 8;

const NOTHING: Ticket[] = [];

export const ProjectPeek: FC<{ path: string }> = ({ path }) => {
  const project = useProjectOf()(path);

  const chats =
    useDashboardPart((dashboard) => sectionItems(dashboard, projectSection(path))).data ?? NOTHING;

  const more = chats.length - SHOWN;

  return (
    <>
      <header className="peek-heading">
        <span className="row-mark">{project && <ProjectIcon project={project} />}</span>
        <h3>{project?.name}</h3>
      </header>
      {chats.length > 0 ? (
        <PeekRows
          label="Chats"
          rows={chats.slice(0, SHOWN).map((chat) => ({
            key: chat.key,
            mark: isChat(chat) ? (
              <ChatStatus chat={chat} />
            ) : (
              <RowStatus item={chat} status={chat.status} />
            ),
            title: chat.summary,
            note: rowKey(chat.key),
            provider: chat.provider,
            here: true,
          }))}
        />
      ) : (
        <p className="peek-facts">Nothing in here yet.</p>
      )}
      {more > 0 && <p className="peek-facts">{more} more</p>}
    </>
  );
};

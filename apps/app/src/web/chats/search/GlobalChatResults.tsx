import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import type { FC } from 'react';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { TicketItem } from '~/web/tickets/TicketItem';

import { ChatItem } from '../ChatItem';
import { ProjectIcon } from '../projects/ProjectIcon';
import type { useGlobalChatSearch } from './useGlobalChatSearch';
import '../assets/global-chat-search.css';

const UNPROJECTED_LABELS = { chat: 'Chat', coding: 'Development', general: 'Development' };

type GlobalChatResultsProps = {
  search: ReturnType<typeof useGlobalChatSearch>;
  selected: string;
  onSelect: (key: string) => void;
};

type ResultRowProps = Omit<GlobalChatResultsProps, 'search'> & {
  item: Ticket;
  projects: readonly Project[];
};

const ResultRow: FC<ResultRowProps> = ({ item, projects, selected, onSelect }) => {
  const project = projects.find((candidate) => candidate.path === item.repository);

  const lead = (
    <span className="global-chat-result-project">
      {project && <ProjectIcon project={project} />}
      {project?.name ??
        (item.repository ? repositoryName(item.repository) : UNPROJECTED_LABELS[item.kind])}
    </span>
  );

  return isChat(item) ? (
    <ChatItem chat={item} selected={selected === item.key} onSelect={onSelect} lead={lead} />
  ) : (
    <TicketItem ticket={item} selected={selected === item.key} onSelect={onSelect} lead={lead} />
  );
};

const count = (items: readonly Ticket[]) =>
  `${items.length} ${items.length === 1 ? 'conversation' : 'conversations'}`;

export const GlobalChatResults: FC<GlobalChatResultsProps> = ({ search, selected, onSelect }) => {
  if (!search.active) return null;

  if (search.loading) {
    return (
      <p className="sidebar-empty" role="status">
        Loading conversations…
      </p>
    );
  }

  return (
    <section className="global-chat-results" aria-label="Conversation search results">
      <div className="global-chat-results-heading" role="status">
        <span>{count(search.visible)}</span>
      </div>
      <ConversationList
        className="ticket-list"
        aria-label="Matching conversations across all projects"
        selected={selected}
        renderEmptyState={() => (
          <p className="sidebar-empty" role="status">
            No conversations match this search and filter.
          </p>
        )}
      >
        {search.visible.map((item) => (
          <ResultRow
            key={item.key}
            item={item}
            projects={search.projects}
            selected={selected}
            onSelect={onSelect}
          />
        ))}
      </ConversationList>
      {search.archived.length > 0 && (
        <>
          <h3 className="global-chat-results-heading global-chat-results-archived">
            Archived <span className="subtle-count">{search.archived.length}</span>
          </h3>
          <ConversationList
            className="ticket-list"
            aria-label="Matching archived conversations"
            selected={selected}
          >
            {search.archived.map((item) => (
              <ResultRow
                key={item.key}
                item={item}
                projects={search.projects}
                selected={selected}
                onSelect={onSelect}
              />
            ))}
          </ConversationList>
        </>
      )}
    </section>
  );
};

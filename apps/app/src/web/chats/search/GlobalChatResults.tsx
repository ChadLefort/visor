import type { Ticket } from '@visor/shared/chats/ticket';
import type { FC } from 'react';

import { ConversationList } from '~/web/conversation-list/ConversationList';
import { LocalRow } from '~/web/tickets/PriorityList';

import type { useGlobalChatSearch } from './useGlobalChatSearch';
import '../assets/global-chat-search.css';

type GlobalChatResultsProps = {
  search: ReturnType<typeof useGlobalChatSearch>;
  selected: string;
  onSelect: (key: string) => void;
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
          <LocalRow
            key={item.key}
            item={item}
            selected={selected}
            onSelect={onSelect}
            project={search.projects.find(({ path }) => path === item.repository)}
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
              <LocalRow
                key={item.key}
                item={item}
                selected={selected}
                onSelect={onSelect}
                project={search.projects.find(({ path }) => path === item.repository)}
              />
            ))}
          </ConversationList>
        </>
      )}
    </section>
  );
};

import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { linkedId } from '@visor/shared/link-picker/offer';
import { MAX_LINKS } from '@visor/shared/todos/planning-links';
import { projectName } from '@visor/shared/todos/start-words';
import { JiraIcon } from '@visor/ui/marks/BrandIcons';
import type { FC } from 'react';

import { useConversationsWith } from '~/web/archive/archive';
import { useDashboard } from '~/web/data/dashboard';
import { LinkPicker } from '~/web/link-picker/LinkPicker';
import { conversationChip, webLinkChip } from '~/web/planning/link-chip-data';
import { LinkChips } from '~/web/planning/LinkChips';
import type { LinkChip } from '~/web/planning/LinkChips';

import { capturedTicket } from './capture-links';
import type { CapturedLinks } from './capture-links';
import { TodoProjectIcon } from './TodoProject';

export type CaptureLinksProps = {
  links: CapturedLinks;
  typed?: string;
  disabled: boolean;
  onChange: (links: CapturedLinks) => void;
};

const useChips = ({ links, typed }: CaptureLinksProps) => {
  const dashboard = useDashboard().data;
  const projects = dashboard?.projects ?? [];
  const conversations = useConversationsWith(dashboard, [...links.conversationKeys]);
  const ticket = capturedTicket(links, typed);

  const chips: LinkChip[] = [
    ...(ticket
      ? [
          {
            id: `ticket:${ticket}`,
            label: ticket,
            icon: <JiraIcon size={14} />,
          },
        ]
      : []),
    ...(links.project
      ? [
          {
            id: `project:${links.project}`,
            label: projectName(links.project, projects),
            icon: (
              <TodoProjectIcon project={projects.find((item) => item.path === links.project)} />
            ),
          },
        ]
      : []),
    ...links.conversationKeys.map((key) => ({
      ...conversationChip(key, conversations),
      id: `chat:${key}`,
    })),
    ...links.urls.map((url) => ({ ...webLinkChip(url), id: `url:${url}` })),
  ];

  return { chips, conversations, ticket };
};

const removed = (links: CapturedLinks, id: string, ticket?: string): CapturedLinks => {
  const colon = id.indexOf(':');
  const kind = id.slice(0, colon);
  const value = id.slice(colon + 1);

  if (kind === 'ticket') return { ...links, ticket: undefined, typedOff: ticket };

  if (kind === 'project') return { ...links, project: undefined };

  if (kind === 'chat') {
    return { ...links, conversationKeys: links.conversationKeys.filter((key) => key !== value) };
  }

  return { ...links, urls: links.urls.filter((url) => url !== value) };
};

const picked = (links: CapturedLinks, choice: LinkChoice): CapturedLinks => {
  if (choice.kind === 'ticket') return { ...links, ticket: choice.key };

  if (choice.kind === 'project') return { ...links, project: choice.path };

  if (choice.kind === 'chat') {
    return { ...links, conversationKeys: [...links.conversationKeys, choice.key] };
  }

  return choice.kind === 'url' ? { ...links, urls: [...links.urls, choice.url] } : links;
};

export const CaptureLinks: FC<CaptureLinksProps> = (props) => {
  const { links, disabled, onChange } = props;
  const { chips, conversations, ticket } = useChips(props);
  const count = links.conversationKeys.length + links.urls.length;

  return (
    <LinkChips
      label="Links for the new todo"
      links={chips}
      disabled={disabled}
      onRemove={(id) => onChange(removed(links, id, ticket))}
      picker={
        <LinkPicker
          className="filter-chip todo-capture-link"
          placement="bottom end"
          offer={{ work: true, pulls: false, projects: true, web: true, chats: conversations }}
          linked={{
            ticket: ticket ? [ticket] : [],
            project: links.project ? [links.project] : [],
            chat: links.conversationKeys,
            url: links.urls,
          }}
          single={['ticket', 'project']}
          full={count >= MAX_LINKS ? ['chat', 'url'] : []}
          isDisabled={disabled}
          onLink={(choice) => onChange(picked(links, choice))}
          onUnlink={(choice) => onChange(removed(links, linkedId(choice), ticket))}
        />
      }
    />
  );
};

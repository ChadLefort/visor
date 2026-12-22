import { isChat } from '../chats/ticket';
import type { Ticket } from '../chats/ticket';
import { splitRepository } from '../github/github';
import type { GithubPull } from '../github/github';
import type { JiraIssue } from '../jira/jira-panel';
import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';

export type PaletteEntry = { id: string; label: string; detail: string };

type Conversation = Pick<Ticket, 'key' | 'kind' | 'summary' | 'repository'>;

export const conversationDetail = (item: Conversation) => {
  if (!isChat(item)) return item.key;

  return item.repository ? repositoryName(item.repository) : 'Chat';
};

const ARCHIVED = [
  { category: 'chats', title: 'Archived chats' },
  { category: 'tickets', title: 'Archived tickets' },
] as const;

export const archivedGroups = <T extends Conversation>(items: readonly T[]) =>
  ARCHIVED.map(({ category, title }) => ({
    category,
    title,
    entries: items
      .filter((item) => isChat(item) === (category === 'chats'))
      .map((item) => ({
        id: `archived:${item.key}`,
        label: item.summary,
        detail: conversationDetail(item),
        item,
      })),
  }));

export const projectEntry = ({ path, name }: Pick<Project, 'path' | 'name'>): PaletteEntry => ({
  id: `project:${path}`,
  label: `New chat in ${name}`,
  detail: 'Project',
});

export const issueEntry = ({ key, summary }: Pick<JiraIssue, 'key' | 'summary'>): PaletteEntry => ({
  id: `jira:${key}`,
  label: summary,
  detail: key,
});

export const pullEntry = ({
  repository,
  number,
  title,
}: Pick<GithubPull, 'repository' | 'number' | 'title'>): PaletteEntry => ({
  id: `github:${repository}#${number}`,
  label: title,
  detail: `${splitRepository(repository).name}#${number}`,
});

/* oxlint-disable react-doctor/only-export-components -- The link resolver sits beside the panel. */
import { chatTickets } from '@visor/shared/chats';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { Project, Ticket } from '@visor/shared/types';
import { call } from '@visor/ui/api';
import { Button, IconButton } from '@visor/ui/controls';
import { ResponsivePopover } from '@visor/ui/ResponsivePopover';
import { StatusIcon } from '@visor/ui/ui';
import { MessageSquarePlus, X } from 'lucide-react';
import type { FC } from 'react';
import { Menu, MenuItem, MenuTrigger, Text } from 'react-aria-components';
import * as z from 'zod/mini';

import { ARCHIVED_KEY, useArchivedMatches } from '@/web/archive/archive';
import { useStartNewChat } from '@/web/chats/hooks';
import { chatLinkBody, type ChatLinkChange, relinked, withConversation } from '@/web/ci/chat-links';
import { ticketPulls } from '@/web/ci/pulls';
import { conversation, keyed } from '@/web/data/conversations';
import { useDashboard } from '@/web/data/dashboard';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { refreshDashboard } from '@/web/data/update-dashboard';
import { LinkPicker } from '@/web/link-picker/LinkPicker';
import { useSelectedTicket } from '@/web/router/workspace-state';
import { confirmInto, useOptimisticChanges } from '@/web/shared/useOptimisticChanges';
import '@/web/runs/assets/toolbar.css';

/** A Jira issue or pull request that chats and runs can point at. */
export type LinkTarget =
  | { kind: 'ticket'; key: string; summary: string }
  | { kind: 'pull'; url: string; repository: string };

// A Jira run is its ticket; anything else points at the issue or pull request through a link. A
// finished stacked part is the conversation's history, so it's there but can't be unlinked.
const linkedThrough = (item: Ticket, target: LinkTarget) => {
  if (target.kind === 'pull') {
    if (item.results.some((result) => result.part?.pullRequest?.url === target.url)) return 'part';

    return ticketPulls(item).some((pull) => pull.url === target.url) ? 'link' : undefined;
  }

  if (item.source === 'jira' && item.key === target.key) return 'source';

  return chatTickets(item).some(({ key }) => key === target.key) ? 'link' : undefined;
};

const linkedItems = (dashboard: Dashboard | undefined, target: LinkTarget) =>
  conversationsOf(dashboard).filter((item) => linkedThrough(item, target));

/**
 * The conversations working on an issue or pull request: the dashboard's, then the archived ones
 * the backend finds, which the dashboard doesn't list.
 */
export const useLinkedConversations = (dashboard: Dashboard | undefined, target?: LinkTarget) => {
  const open = target ? linkedItems(dashboard, target) : [];

  const archived = useArchivedMatches({
    linked: target && (target.kind === 'pull' ? target.url : target.key),
  }).data?.filter((item) => !open.some((row) => row.key === item.key));

  return [...open, ...(archived ?? [])];
};

/** Every Jira key a conversation points at, read once per dashboard for the Jira view's rows. */
export const linkedTicketKeys = (dashboard: Dashboard) => [
  ...new Set(
    conversationsOf(dashboard).flatMap((item) => [
      ...(item.source === 'jira' ? [item.key] : []),
      ...chatTickets(item).map(({ key }) => key),
    ]),
  ),
];

/** Every pull request a conversation points at or finished a part on, for GitHub's rows. */
export const linkedPullUrls = (dashboard: Dashboard) => [
  ...new Set(
    conversationsOf(dashboard).flatMap((item) => [
      ...item.results.flatMap((result) => result.part?.pullRequest?.url ?? []),
      ...ticketPulls(item).map((pull) => pull.url),
    ]),
  ),
];

const KIND_LABELS: Record<Ticket['kind'], string> = {
  chat: 'Chat',
  coding: 'Development',
  general: 'Development',
};

// What this panel's link does to one chat, as a change to that chat's links.
const targetChange = (target: LinkTarget, set: boolean): ChatLinkChange =>
  target.kind === 'pull'
    ? { kind: 'pull', url: target.url, set }
    : { kind: 'ticket', key: target.key, summary: target.summary, set };

/** A chat linked or unlinked, with its title to name it if that fails. */
const LinkChangeSchema = z.object({ key: z.string(), summary: z.string(), set: z.boolean() });

type LinkChange = z.infer<typeof LinkChangeSchema>;

const applyLink = (dashboard: Dashboard, target: LinkTarget, { key, set }: LinkChange) =>
  withConversation(dashboard, key, (item) => relinked(item, targetChange(target, set)));

type LinkedListProps = {
  items: Ticket[];
  target: LinkTarget;
  onSelect: (key: string) => void;
  onRemove: (item: Ticket) => void;
};

const LinkedList: FC<LinkedListProps> = ({ items, target, onSelect, onRemove }) => (
  <ul className="panel-linked-list">
    {items.map((item) => (
      <li key={item.key}>
        <Button
          className="button button-quiet panel-linked-item"
          onPress={() => onSelect(item.key)}
        >
          <StatusIcon status={item.status} />
          <span className="panel-linked-summary">{item.summary}</span>
          <span className="badge">{KIND_LABELS[item.kind]}</span>
        </Button>
        {linkedThrough(item, target) === 'link' && (
          <IconButton label={`Remove link to ${item.summary}`} onPress={() => onRemove(item)}>
            <X size={15} aria-hidden="true" />
          </IconButton>
        )}
      </li>
    ))}
  </ul>
);

// A pull request's chat starts in the project with the same repository name, unless two
// projects share it and the owner has to say which. An issue's chat can start in any project.
export const chatProjects = (dashboard: Dashboard | undefined, target: LinkTarget) => {
  const projects = dashboard?.projects ?? [];

  if (target.kind === 'ticket') return projects;

  const name = target.repository.split('/')[1];

  return projects.filter((item) => item.name === name);
};

// Started without a project, a chat is the plain kind. Only an issue offers both.
const GENERAL_CHAT = 'general';

type StartChatProps = { target: LinkTarget; projects: Project[]; onStart: (path?: string) => void };

const StartChatMenu: FC<StartChatProps> = ({ target, projects, onStart }) => (
  <Menu
    className="run-actions-menu"
    aria-label="Start a chat in"
    onAction={(key) => onStart(key === GENERAL_CHAT ? undefined : String(key))}
  >
    {target.kind === 'ticket' && (
      <MenuItem id={GENERAL_CHAT} textValue="Chat" className="menu-option-plain">
        <span aria-hidden="true" />
        <Text slot="label">Chat</Text>
      </MenuItem>
    )}
    {projects.map((project) => (
      <MenuItem
        key={project.path}
        id={project.path}
        textValue={project.path}
        className="menu-option-plain"
      >
        <span aria-hidden="true" />
        <Text slot="label">{project.name}</Text>
        <Text slot="description">{project.path}</Text>
      </MenuItem>
    ))}
  </Menu>
);

// With one place to go the chat starts at once; with more, the owner picks where.
const StartChat: FC<StartChatProps> = ({ target, projects, onStart }) => {
  if (target.kind === 'pull' ? projects.length < 2 : !projects.length)
    return (
      <IconButton
        label="Start a chat"
        className="aside-heading-action"
        onPress={() => onStart(projects[0]?.path)}
      >
        <MessageSquarePlus size={15} />
      </IconButton>
    );

  return (
    <MenuTrigger>
      <IconButton label="Start a chat" className="aside-heading-action">
        <MessageSquarePlus size={15} />
      </IconButton>
      <ResponsivePopover
        title="Start a chat in"
        className="run-actions-popover"
        placement="bottom end"
      >
        <StartChatMenu target={target} projects={projects} onStart={onStart} />
      </ResponsivePopover>
    </MenuTrigger>
  );
};

// Each link shows at once and goes to the backend behind it, one at a time; the dashboard's stream
// then brings what it recorded.
const useLinkChanges = (target: LinkTarget, reported: Dashboard | undefined) => {
  const { pending, push } = useOptimisticChanges({
    mutationKey: ['links', target.kind === 'pull' ? target.url : target.key],
    schema: LinkChangeSchema,
    send: ({ key, set }: LinkChange) =>
      call(
        conversation.links.$post({ ...keyed(key), json: chatLinkBody(targetChange(target, set)) }),
      ),
    confirm: (client, change) =>
      confirmInto<Dashboard>(client, DASHBOARD_KEY, (dashboard) =>
        applyLink(dashboard, target, change),
      ),
    failed: ({ summary, set }) => (set ? `link ${summary}` : `remove the link to ${summary}`),
    retry: true,
    // An archived chat's link shows in the archived list, which the dashboard's stream doesn't bring.
    refresh: (client) =>
      Promise.all([
        refreshDashboard(client, { streamed: true }),
        client.invalidateQueries({ queryKey: ARCHIVED_KEY }),
      ]),
  });

  const dashboard =
    reported && pending.reduce((shown, change) => applyLink(shown, target, change), reported);

  const link = ({ key, summary }: { key: string; summary: string }, set: boolean) =>
    push({ key, summary, set });

  return { dashboard, link };
};

const useLinkedWork = (target: LinkTarget) => {
  const reported = useDashboard();
  const [, select] = useSelectedTicket();
  const startNew = useStartNewChat();
  const { dashboard, link } = useLinkChanges(target, reported.data);
  const linked = useLinkedConversations(dashboard, target);

  // A chat holds several tickets and pull requests, so any chat is offered.
  const chats = (dashboard?.chats ?? []).toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  const projects = chatProjects(dashboard, target);

  return { select, startNew, linked, link, chats, projects };
};

// The chats and runs working on an issue or pull request, and the ways to add one.
export const LinkedItems: FC<{ target: LinkTarget }> = ({ target }) => {
  const { select, startNew, linked, link, chats, projects } = useLinkedWork(target);

  return (
    <section className="panel-linked" aria-labelledby="panel-linked-title">
      <div className="aside-heading">
        <h3 id="panel-linked-title">Linked work</h3>
        <StartChat
          target={target}
          projects={projects}
          onStart={(path) => startNew(path, target.kind === 'pull' ? target.url : target.key)}
        />
        <LinkPicker
          className="button panel-linked-add"
          placement="bottom end"
          offer={{ chats }}
          linked={{ chat: linked.map((item) => item.key) }}
          locked={{
            chat: linked
              .filter((item) => linkedThrough(item, target) !== 'link')
              .map((item) => item.key),
          }}
          onLink={(choice) => {
            if (choice.kind === 'chat') link(choice, true);
          }}
          onUnlink={(choice) => {
            if (choice.kind === 'chat') link(choice, false);
          }}
        />
      </div>
      {linked.length === 0 && <p className="panel-muted">No chat or run is linked yet.</p>}
      {linked.length > 0 && (
        <LinkedList
          items={linked}
          target={target}
          onSelect={select}
          onRemove={(item) => link(item, false)}
        />
      )}
    </section>
  );
};

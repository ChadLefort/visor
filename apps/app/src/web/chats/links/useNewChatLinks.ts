import { useQuery } from '@tanstack/react-query';
import { type ChatLink, parseChatLink } from '@visor/shared/chats';
import { type GithubPull, PULL_REQUEST_URL } from '@visor/shared/github';
import type { PlanningSource } from '@visor/shared/planning';
import type { Worktree } from '@visor/shared/projects';
import type { Project } from '@visor/shared/types';
import { useState } from 'react';

import { pullOptions, pullsOptions } from '@/web/github/queries';
import { issueOptions } from '@/web/jira/queries';
import type { LinkChoice } from '@/web/link-picker/useLinkSearch';
import { repositoryName } from '@/web/repositories/RepositoryPicker';

import { rememberFolder } from './folders';

/**
 * Where a new chat works: a project's folder, a new worktree or one of its worktrees, or for a
 * chat outside projects, no folder or one the owner chose.
 */
export type Place =
  | { kind: 'folder' }
  | { kind: 'worktree' }
  | { kind: 'existing'; worktree: Worktree }
  | { kind: 'chosen'; path: string; label: string };

type DraftTicket = { key: string; summary?: string; fromWorktree?: true };

/** The open pull request a worktree's branch has, among the owner's. */
export const worktreePull = (pulls: GithubPull[], project: string, branch: string) =>
  pulls.find(
    (pull) =>
      pull.state === 'open' &&
      pull.branch === branch &&
      pull.repository.split('/').at(-1) === repositoryName(project),
  );

// What a link from elsewhere, like a to-do's "Do with an agent" or a deep link, starts the chat with.
const seeded = (link?: string): NonNullable<ChatLink['links']> & { source?: PlanningSource } => {
  const parsed = parseChatLink(link);

  return parsed?.planningSource ? { source: parsed.planningSource } : (parsed?.links ?? {});
};

/** The request's folder and mode for where the chat works. */
const placeRequest = (project: Project | undefined, place: Place) => {
  if (place.kind === 'existing' && project)
    return { folder: project.path, mode: 'worktree' as const, worktree: place.worktree.path };

  if (place.kind === 'chosen') return { folder: place.path, mode: 'folder' as const };

  if (!project) return { mode: 'folder' as const };

  return { folder: project.path, mode: place.kind === 'worktree' ? 'worktree' : 'folder' } as const;
};

const pullTarget = (url: string | undefined) => {
  const [, owner, repo, number] = (url && PULL_REQUEST_URL.exec(url)) || [];

  return owner && repo && number
    ? { repository: `${owner}/${repo}`, number: Number(number) }
    : undefined;
};

/**
 * What a new chat starts linked to: where it works, a Jira ticket, a pull request and a to-do or
 * event, one of each, whichever way each was linked. Picking a worktree links the ticket its branch
 * names at once, and its open pull request once GitHub says.
 */
export const useNewChatLinks = (project: Project | undefined, link: string | undefined) => {
  const [place, setPlace] = useState<Place>({ kind: 'folder' });
  const [ticket, setTicket] = useState<DraftTicket | undefined>(() => seeded(link).linkedTicket);
  const [pull, setPull] = useState(() => seeded(link).pullRequest);
  const [source, setSource] = useState(() => seeded(link).source);
  const [seed, setSeed] = useState(link);
  // The worktree branch whose pull request is still to be found, until it's found or removed.
  const [awaiting, setAwaiting] = useState<string>();

  // Starting from another ticket, pull request, to-do or event, the chat links that one instead.
  if (seed !== link) {
    setSeed(link);
    setTicket(seeded(link).linkedTicket);
    setPull(seeded(link).pullRequest);
    setSource(seeded(link).source);
  }

  const pulls = useQuery({ ...pullsOptions, enabled: Boolean(awaiting) });

  const found =
    awaiting && project
      ? worktreePull(pulls.data?.authored ?? [], project.path, awaiting)
      : undefined;

  const pullUrl = pull ?? found?.url;
  const target = pullTarget(pullUrl);
  const issue = useQuery({ ...issueOptions(ticket?.key ?? ''), enabled: Boolean(ticket) }).data;

  const pullDetail = useQuery({
    ...pullOptions(target?.repository ?? '', target?.number ?? 0),
    enabled: Boolean(target),
  }).data?.pull;

  const choosePlace = (next: Place) => {
    setPlace(next);
    setAwaiting(next.kind === 'existing' ? next.worktree.branch : undefined);

    const worktreeTicket = next.kind === 'existing' ? next.worktree.ticket : undefined;

    if (worktreeTicket) setTicket({ key: worktreeTicket, fromWorktree: true });
    else if (ticket?.fromWorktree) setTicket(undefined);
  };

  // A second of a kind takes the first one's place; a to-do and an event take each other's.
  const add = (choice: LinkChoice) => {
    if (choice.kind === 'todo' || choice.kind === 'event')
      setSource({ kind: choice.kind, id: choice.item.id });
    else if (choice.kind === 'ticket')
      setTicket({ key: choice.key, ...(choice.summary ? { summary: choice.summary } : {}) });
    else if (choice.kind === 'pull') {
      setPull(choice.url);
      setAwaiting(undefined);
    }
  };

  const remove = (kind: 'ticket' | 'pull' | 'source') => {
    if (kind === 'ticket') setTicket(undefined);
    else if (kind === 'source') setSource(undefined);
    else {
      setPull(undefined);
      setAwaiting(undefined);
    }
  };

  const summary = (ticket?.summary ?? issue?.summary)?.slice(0, 300);

  return {
    place,
    choosePlace,
    ticket: ticket && { key: ticket.key, issue },
    pull: pullUrl && target ? { url: pullUrl, ...target, detail: pullDetail } : undefined,
    source,
    finding: Boolean(awaiting) && !pullUrl && pulls.isPending,
    add,
    remove,
    request: () => {
      const links = {
        ...(ticket ? { linkedTicket: { key: ticket.key, ...(summary ? { summary } : {}) } } : {}),
        ...(pullUrl ? { pullRequest: pullUrl } : {}),
      };

      return {
        ...placeRequest(project, place),
        links: ticket || pullUrl ? links : undefined,
        planningSource: source,
      };
    },
    /** Keeps a folder outside projects among the recent ones, once a chat starts there. */
    remember: () => {
      if (place.kind === 'chosen') rememberFolder(place.path, place.label);
    },
  };
};

export type NewChatLinks = ReturnType<typeof useNewChatLinks>;

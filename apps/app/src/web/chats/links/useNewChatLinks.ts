import { useQueries, useQuery } from '@tanstack/react-query';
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

// What a link from elsewhere, like a todo's "Do with an agent" or a deep link, starts the chat with.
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

const seededTickets = (link: string | undefined): DraftTicket[] => {
  const ticket = seeded(link).linkedTicket;

  return ticket ? [ticket] : [];
};

const seededPulls = (link: string | undefined) => {
  const pull = seeded(link).pullRequest;

  return pull ? [pull] : [];
};

// The worktree's ticket first, as it names the branch, in place of the one the last worktree named.
const withWorktreeTicket = (tickets: DraftTicket[], key: string | undefined): DraftTicket[] => {
  const picked = tickets.filter((ticket) => !ticket.fromWorktree && ticket.key !== key);

  return key ? [{ key, fromWorktree: true }, ...picked] : picked;
};

/** Each ticket with what Jira says of it, and each pull request with what GitHub says. */
const useLinkDetails = (tickets: DraftTicket[], urls: string[]) => {
  // Each is asked for once it's linked, as the page's other reads wait to be.
  const issues = useQueries({
    queries: tickets.map(({ key }) => ({ ...issueOptions(key), enabled: true })),
  });

  const targets = urls.flatMap((url) => {
    const target = pullTarget(url);

    return target ? [{ url, ...target }] : [];
  });

  const details = useQueries({
    queries: targets.map(({ repository, number }) => ({
      ...pullOptions(repository, number),
      enabled: true,
    })),
  });

  return {
    tickets: tickets.map(({ key, summary }, index) => ({
      key,
      summary,
      issue: issues[index]?.data,
    })),
    pulls: targets.map((target, index) => ({ ...target, detail: details[index]?.data?.pull })),
  };
};

const requestLinks = (tickets: ReturnType<typeof useLinkDetails>['tickets'], pulls: string[]) => {
  const [primary, ...others] = tickets.map(({ key, summary, issue }) => {
    const short = (summary ?? issue?.summary)?.slice(0, 300);

    return { key, ...(short ? { summary: short } : {}) };
  });

  const [pull, ...morePulls] = pulls;

  // The first of each goes in the single field older instances read too.
  return primary || pull
    ? {
        ...(primary ? { linkedTicket: primary } : {}),
        ...(others.length ? { linkedTickets: others } : {}),
        ...(pull ? { pullRequest: pull } : {}),
        ...(morePulls.length ? { pullRequests: morePulls } : {}),
      }
    : undefined;
};

/** The tickets and pull requests a new chat starts with, as the owner picks and removes them. */
const useDraftLinks = (link: string | undefined) => {
  const [tickets, setTickets] = useState(() => seededTickets(link));
  const [picked, setPicked] = useState(() => seededPulls(link));
  const [source, setSource] = useState(() => seeded(link).source);
  const [seed, setSeed] = useState(link);

  // Starting from another ticket, pull request, todo or event, the chat links that one instead.
  if (seed !== link) {
    setSeed(link);
    setTickets(seededTickets(link));
    setPicked(seededPulls(link));
    setSource(seeded(link).source);
  }

  // Tickets and pull requests join the ones linked; a todo and an event take each other's place.
  const add = (choice: LinkChoice) => {
    if (choice.kind === 'todo' || choice.kind === 'event')
      setSource({ kind: choice.kind, id: choice.item.id });
    else if (choice.kind === 'ticket' && !tickets.some(({ key }) => key === choice.key))
      setTickets([
        ...tickets,
        { key: choice.key, ...(choice.summary ? { summary: choice.summary } : {}) },
      ]);
    else if (choice.kind === 'pull' && !picked.includes(choice.url))
      setPicked([...picked, choice.url]);
  };

  const remove = (kind: 'ticket' | 'pull' | 'source', value?: string) => {
    if (kind === 'ticket') setTickets(tickets.filter(({ key }) => key !== value));
    else if (kind === 'source') setSource(undefined);
    else setPicked(picked.filter((url) => url !== value));
  };

  return { tickets, setTickets, picked, source, add, remove };
};

/**
 * What a new chat starts linked to: where it works, its Jira tickets and pull requests and a todo or
 * event, whichever way each was linked. Picking a worktree links the ticket its branch names at
 * once, first, and its open pull request once GitHub says.
 */
export const useNewChatLinks = (project: Project | undefined, link: string | undefined) => {
  const [place, setPlace] = useState<Place>({ kind: 'folder' });
  const draft = useDraftLinks(link);
  // The worktree branch whose pull request is still to be found, until it's found or removed.
  const [awaiting, setAwaiting] = useState<string>();
  const mine = useQuery({ ...pullsOptions, enabled: Boolean(awaiting) });

  const found =
    awaiting && project
      ? worktreePull(mine.data?.authored ?? [], project.path, awaiting)
      : undefined;

  // The worktree's pull request first, as it's the one the work is on.
  const urls = [...(found ? [found.url] : []), ...draft.picked.filter((url) => url !== found?.url)];
  const details = useLinkDetails(draft.tickets, urls);

  const choosePlace = (next: Place) => {
    setPlace(next);
    setAwaiting(next.kind === 'existing' ? next.worktree.branch : undefined);
    draft.setTickets((list) =>
      withWorktreeTicket(list, next.kind === 'existing' ? next.worktree.ticket : undefined),
    );
  };

  return {
    place,
    choosePlace,
    tickets: details.tickets,
    pulls: details.pulls,
    source: draft.source,
    finding: Boolean(awaiting) && !found && mine.isPending,
    add: draft.add,
    remove: ({ kind, value }: { kind: 'ticket' | 'pull' | 'source'; value?: string }) => {
      draft.remove(kind, value);

      if (kind === 'pull' && value === found?.url) setAwaiting(undefined);
    },
    request: () => ({
      ...placeRequest(project, place),
      links: requestLinks(details.tickets, urls),
      planningSource: draft.source,
    }),
    /** Keeps a folder outside projects among the recent ones, once a chat starts there. */
    remember: () => {
      if (place.kind === 'chosen') rememberFolder(place.path, place.label);
    },
  };
};

export type NewChatLinks = ReturnType<typeof useNewChatLinks>;

/** What a new chat's folder chip, and a phone's + menu, call where it works. */
export const placeLabel = (place: Place, project?: Project) => {
  switch (place.kind) {
    case 'existing':
      return place.worktree.branch;
    case 'chosen':
      return repositoryName(place.path);
    case 'worktree':
      return 'New worktree';
    default:
      return project ? 'In the folder' : 'No folder';
  }
};

import { useQueries, useQuery } from '@tanstack/react-query';
import { parseChatLink, ticketLink } from '@visor/shared/chats/chats';
import type { ChatLink } from '@visor/shared/chats/chats';
import { parsePullUrl } from '@visor/shared/github/github';
import type { GithubPull } from '@visor/shared/github/github';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import { repositoryName } from '@visor/shared/projects/project-groups';
import type { Project } from '@visor/shared/projects/projects';
import type { Worktree } from '@visor/shared/projects/repositories';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { vmHolds } from '@visor/shared/vms/vm-holds';
import { useState } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { pullOptions, pullsOptions } from '~/web/github/queries';
import { issueOptions } from '~/web/jira/queries';

import { rememberDirectory } from './directories';

export type Place =
  | { kind: 'folder' }
  | { kind: 'worktree' }
  | { kind: 'existing'; worktree: Worktree }
  | { kind: 'chosen'; path: string; label: string };

type DraftTicket = { key: string; summary?: string; fromWorktree?: true };

export const worktreePull = (pulls: GithubPull[], project: string, branch: string) =>
  pulls.find(
    (pull) =>
      pull.state === 'open' &&
      pull.branch === branch &&
      pull.repository.split('/').at(-1) === repositoryName(project),
  );

const seeded = (link?: string): NonNullable<ChatLink['links']> & { source?: PlanningSource } => {
  const parsed = parseChatLink(link);

  return parsed?.planningSource ? { source: parsed.planningSource } : (parsed?.links ?? {});
};

const placeRequest = (project: Project | undefined, place: Place) => {
  if (place.kind === 'existing' && project) {
    return { folder: project.path, mode: 'worktree' as const, worktree: place.worktree.path };
  }

  if (place.kind === 'chosen') return { folder: place.path, mode: 'folder' as const };

  if (!project) return { mode: 'folder' as const };

  return { folder: project.path, mode: place.kind === 'worktree' ? 'worktree' : 'folder' } as const;
};

const pullTarget = (url: string | undefined) => {
  const pull = url ? parsePullUrl(url) : undefined;

  return pull && { repository: `${pull.owner}/${pull.repo}`, number: Number(pull.number) };
};

const seededTickets = (link: string | undefined): DraftTicket[] => {
  const ticket = seeded(link).linkedTicket;

  return ticket ? [ticket] : [];
};

const seededPulls = (link: string | undefined) => {
  const pull = seeded(link).pullRequest;

  return pull ? [pull] : [];
};

const withWorktreeTicket = (tickets: DraftTicket[], key: string | undefined): DraftTicket[] => {
  const picked = tickets.filter((ticket) => !ticket.fromWorktree && ticket.key !== key);

  return key ? [{ key, fromWorktree: true }, ...picked] : picked;
};

const useLinkDetails = (tickets: DraftTicket[], urls: string[]) => {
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
  const [primary, ...others] = tickets.map(({ key, summary, issue }) =>
    ticketLink(key, summary ?? issue?.summary),
  );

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

const useDraftLinks = (link: string | undefined) => {
  const [tickets, setTickets] = useState(() => seededTickets(link));
  const [picked, setPicked] = useState(() => seededPulls(link));
  const [source, setSource] = useState(() => seeded(link).source);
  const [seed, setSeed] = useState(link);

  if (seed !== link) {
    setSeed(link);
    setTickets(seededTickets(link));
    setPicked(seededPulls(link));
    setSource(seeded(link).source);
  }

  const add = (choice: LinkChoice) => {
    if (choice.kind === 'todo' || choice.kind === 'event') {
      setSource({ kind: choice.kind, id: choice.item.id });
    } else if (choice.kind === 'ticket' && !tickets.some(({ key }) => key === choice.key)) {
      setTickets([
        ...tickets,
        { key: choice.key, ...(choice.summary ? { summary: choice.summary } : {}) },
      ]);
    } else if (choice.kind === 'pull' && !picked.includes(choice.url)) {
      setPicked([...picked, choice.url]);
    }
  };

  const remove = (kind: 'ticket' | 'pull' | 'source', value?: string) => {
    if (kind === 'ticket') setTickets(tickets.filter(({ key }) => key !== value));
    else if (kind === 'source') setSource(undefined);
    else setPicked(picked.filter((url) => url !== value));
  };

  return { tickets, setTickets, picked, source, add, remove };
};

const useRunsIn = (project: Project | undefined, place: Place) => {
  const [picked, pick] = useState<string | null>();
  const projects = useDashboardPart((dashboard) => dashboard.projects).data;

  const home =
    place.kind === 'chosen' ? projects?.find(({ path }) => path === place.path) : project;

  const folder =
    place.kind === 'existing'
      ? place.worktree.path
      : place.kind === 'chosen'
        ? place.path
        : project?.path;

  const usual = home?.vm && folder && vmHolds(home.vm, folder) ? home.vm : null;

  return { folder, vm: picked === undefined ? usual : picked, picked, pick };
};

export const useNewChatLinks = (project: Project | undefined, link: string | undefined) => {
  const [place, setPlace] = useState<Place>({ kind: 'folder' });
  const runsIn = useRunsIn(project, place);
  const draft = useDraftLinks(link);
  const [awaiting, setAwaiting] = useState<string>();
  const mine = useQuery({ ...pullsOptions, enabled: Boolean(awaiting) });

  const found =
    awaiting && project
      ? worktreePull(mine.data?.authored ?? [], project.path, awaiting)
      : undefined;

  const urls = [...(found ? [found.url] : []), ...draft.picked.filter((url) => url !== found?.url)];
  const details = useLinkDetails(draft.tickets, urls);

  const choosePlace = (next: Place) => {
    setPlace(next);
    runsIn.pick(undefined);
    setAwaiting(next.kind === 'existing' ? next.worktree.branch : undefined);
    draft.setTickets((list) =>
      withWorktreeTicket(list, next.kind === 'existing' ? next.worktree.ticket : undefined),
    );
  };

  return {
    place,
    choosePlace,
    runsIn,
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
      vm: runsIn.picked,
      links: requestLinks(details.tickets, urls),
      planningSource: draft.source,
    }),
    remember: () => {
      if (place.kind === 'chosen') rememberDirectory(place.path, place.label);
    },
  };
};

export type NewChatLinks = ReturnType<typeof useNewChatLinks>;

export const placeLabel = (place: Place, project?: Project) => {
  switch (place.kind) {
    case 'existing':
      return place.worktree.branch;
    case 'chosen':
      return repositoryName(place.path);
    case 'worktree':
      return 'New worktree';
    default:
      return project ? 'In the directory' : 'No directory';
  }
};

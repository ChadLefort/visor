import { useQueries, useQuery } from '@tanstack/react-query';
import {
  placeRequest,
  requestLinks,
  withLink,
  withoutLink,
  withWorktreeTicket,
  worktreePull,
} from '@visor/shared/chats/chat-place';
import type { DraftLinks, LinkRemoval, Place } from '@visor/shared/chats/chat-place';
import { parseChatLink } from '@visor/shared/chats/chats';
import type { ChatLink } from '@visor/shared/chats/chats';
import { parsePullUrl } from '@visor/shared/github/github';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import type { Project } from '@visor/shared/projects/projects';
import type { PlanningSource } from '@visor/shared/todos/planning';
import { pickedRunsIn } from '@visor/shared/vms/runs-in';
import { useState } from 'react';

import { pullOptions, pullsOptions } from '~/web/github/queries';
import { issueOptions } from '~/web/jira/queries';
import { useRunsIn } from '~/web/vms/hooks';

import { rememberDirectory } from './directories';

const seeded = (link?: string): NonNullable<ChatLink['links']> & { source?: PlanningSource } => {
  const parsed = parseChatLink(link);

  return parsed?.planningSource ? { source: parsed.planningSource } : (parsed?.links ?? {});
};

const linkRemoval = (id: string): LinkRemoval => {
  const colon = id.indexOf(':');
  const value = id.slice(colon + 1);

  if (id.startsWith('ticket:')) return { kind: 'ticket', value };

  return id.startsWith('pull:') ? { kind: 'pull', value } : { kind: 'source' };
};

const pullTarget = (url: string | undefined) => {
  const pull = url ? parsePullUrl(url) : undefined;

  return pull && { repository: `${pull.owner}/${pull.repo}`, number: Number(pull.number) };
};

const seededLinks = (link: string | undefined): DraftLinks => {
  const { linkedTicket, pullRequest, source } = seeded(link);

  return {
    tickets: linkedTicket ? [linkedTicket] : [],
    pulls: pullRequest ? [pullRequest] : [],
    source,
  };
};

const useLinkDetails = (tickets: DraftLinks['tickets'], urls: string[]) => {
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

const useDraftLinks = (link: string | undefined) => {
  const [links, setLinks] = useState(() => seededLinks(link));
  const [seed, setSeed] = useState(link);

  if (seed !== link) {
    setSeed(link);
    setLinks(seededLinks(link));
  }

  return { links, setLinks };
};

export type NewChatSetup = {
  place: Place;
  picked: string | null | undefined;
  links: DraftLinks;
  awaiting: string | undefined;
};

const HERE = { vm: null, choices: [] };

const usePickedRunsIn = (project: Project | undefined, place: Place) => {
  const [picked, pick] = useState<string | null>();
  const { data, isPlaceholderData } = useRunsIn(placeRequest(project, place), project?.vm);
  const vm = pickedRunsIn(data ?? HERE, picked);

  return {
    choices: data?.choices ?? [],
    vm,
    picked,
    pick,
    request: picked === undefined || (data && !isPlaceholderData) ? picked && vm : picked,
  };
};

export const useNewChatLinks = (project: Project | undefined, link: string | undefined) => {
  const [place, setPlace] = useState<Place>({ kind: 'folder' });
  const runsIn = usePickedRunsIn(project, place);
  const { links, setLinks } = useDraftLinks(link);
  const [awaiting, setAwaiting] = useState<string>();
  const mine = useQuery({ ...pullsOptions, enabled: Boolean(awaiting) });

  const found =
    awaiting && project
      ? worktreePull(mine.data?.authored ?? [], project.path, awaiting)
      : undefined;

  const urls = [...(found ? [found.url] : []), ...links.pulls.filter((url) => url !== found?.url)];
  const details = useLinkDetails(links.tickets, urls);

  const choosePlace = (next: Place) => {
    setPlace(next);
    setAwaiting(next.kind === 'existing' ? next.worktree.branch : undefined);
    setLinks((current) =>
      withWorktreeTicket(current, next.kind === 'existing' ? next.worktree.ticket : undefined),
    );
  };

  return {
    place,
    choosePlace,
    runsIn,
    tickets: details.tickets,
    pulls: details.pulls,
    source: links.source,
    finding: Boolean(awaiting) && !found && mine.isPending,
    add: (choice: LinkChoice) => setLinks((current) => withLink(current, choice)),
    remove: (id: string) => {
      const removal = linkRemoval(id);

      setLinks((current) => withoutLink(current, removal));

      if (removal.kind === 'pull' && removal.value === found?.url) setAwaiting(undefined);
    },
    setup: { place, picked: runsIn.picked, links, awaiting } satisfies NewChatSetup,
    putBack: (setup: NewChatSetup) => {
      setPlace(setup.place);
      runsIn.pick(setup.picked);
      setLinks(setup.links);
      setAwaiting(setup.awaiting);
    },
    request: () => ({
      ...placeRequest(project, place),
      vm: runsIn.request,
      links: requestLinks(
        details.tickets.map(({ key, summary, issue }) => ({
          key,
          summary: summary ?? issue?.summary,
        })),
        urls,
      ),
      planningSource: links.source,
    }),
    remember: () => {
      if (place.kind === 'chosen') rememberDirectory(place.path, place.label);
    },
  };
};

export type NewChatLinks = ReturnType<typeof useNewChatLinks>;

import {
  requestLinks,
  withLink,
  withoutLink,
  withWorktreeTicket,
  worktreePull,
} from '@visor/shared/chats/chat-place';
import type { DraftLinks } from '@visor/shared/chats/chat-place';
import { parsePullUrl } from '@visor/shared/github/github';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';
import type { Worktree } from '@visor/shared/projects/repositories';
import { useState } from 'react';

import { useMyPulls } from '../link-picker/useLinkSearch';

type PlannedChoice = Extract<LinkChoice, { kind: 'todo' | 'event' }>;

const pullChoice = (url: string): LinkChoice => ({
  kind: 'pull',
  url,
  number: Number(parsePullUrl(url)?.number),
});

export const useDraftLinks = (project?: string) => {
  const [links, setLinks] = useState<DraftLinks>({ tickets: [], pulls: [] });
  const [planned, setPlanned] = useState<PlannedChoice>();
  const [awaiting, setAwaiting] = useState<string>();
  const mine = useMyPulls(awaiting !== undefined);

  const found = awaiting && project ? worktreePull(mine, project, awaiting)?.url : undefined;
  const pulls = [...(found ? [found] : []), ...links.pulls.filter((url) => url !== found)];

  const linked: LinkChoice[] = [
    ...links.tickets.map(({ key, summary }) => ({ kind: 'ticket' as const, key, summary })),
    ...pulls.map(pullChoice),
    ...(planned ? [planned] : []),
  ];

  return {
    linked,
    follow: (worktree?: Worktree) => {
      setAwaiting(worktree?.branch);
      setLinks((current) => withWorktreeTicket(current, worktree?.ticket));
    },
    link: (choice: LinkChoice) => {
      if (choice.kind === 'todo' || choice.kind === 'event') setPlanned(choice);
      else setLinks((current) => withLink(current, choice));
    },
    unlink: (choice: LinkChoice) => {
      if (choice.kind === 'ticket') {
        setLinks((current) => withoutLink(current, { kind: 'ticket', value: choice.key }));
      } else if (choice.kind === 'pull') {
        setLinks((current) => withoutLink(current, { kind: 'pull', value: choice.url }));

        if (choice.url === found) setAwaiting(undefined);
      } else setPlanned(undefined);
    },
    request: () => ({
      links: requestLinks(links.tickets, pulls),
      planningSource: planned && { kind: planned.kind, id: planned.item.id },
    }),
  };
};

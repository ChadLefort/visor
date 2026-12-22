import { requestLinks, withLink, withoutLink, worktreePull } from '@visor/shared/chats/chat-place';
import { parsePullUrl } from '@visor/shared/github/github';
import type { LinkChoice } from '@visor/shared/link-picker/link-choice';

import { linksOf } from '../drafts/setup';
import { useMyPulls } from '../link-picker/useLinkSearch';
import { useChat } from '../screen/store';

const pullChoice = (url: string): LinkChoice => ({
  kind: 'pull',
  url,
  number: Number(parsePullUrl(url)?.number),
});

export const useDraftLinks = (project?: string) => {
  const setup = useChat((state) => state.setup);
  const changeSetup = useChat((state) => state.changeSetup);
  const { planned, branch } = setup;
  const links = linksOf(setup);
  const mine = useMyPulls(branch !== undefined);

  const found = branch && project ? worktreePull(mine, project, branch)?.url : undefined;
  const pulls = [...(found ? [found] : []), ...links.pulls.filter((url) => url !== found)];

  const linked: LinkChoice[] = [
    ...links.tickets.map(({ key, summary }) => ({ kind: 'ticket' as const, key, summary })),
    ...pulls.map(pullChoice),
    ...(planned ? [planned] : []),
  ];

  return {
    linked,
    link: (choice: LinkChoice) =>
      changeSetup((current) =>
        choice.kind === 'todo' || choice.kind === 'event'
          ? { ...current, planned: choice }
          : { ...current, links: withLink(linksOf(current), choice) },
      ),
    unlink: (choice: LinkChoice) =>
      changeSetup((current) => {
        if (choice.kind === 'ticket') {
          const removal = { kind: 'ticket', value: choice.key } as const;

          return { ...current, links: withoutLink(linksOf(current), removal) };
        }

        if (choice.kind !== 'pull') return { ...current, planned: undefined };

        return {
          ...current,
          links: withoutLink(linksOf(current), { kind: 'pull', value: choice.url }),
          branch: choice.url === found ? undefined : current.branch,
        };
      }),
    request: () => ({
      links: requestLinks(links.tickets, pulls),
      planningSource: planned && { kind: planned.kind, id: planned.item.id },
    }),
  };
};

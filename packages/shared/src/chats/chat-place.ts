import * as z from 'zod/mini';

import type { GithubPull } from '../github/github';
import type { LinkChoice } from '../link-picker/link-choice';
import { repositoryName } from '../projects/project-groups';
import type { Project } from '../projects/projects';
import { WorktreeSchema } from '../projects/repositories';
import { PlanningSourceSchema } from '../todos/planning';
import { ticketLink } from './chats';

export const PlaceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('folder') }),
  z.object({ kind: z.literal('worktree') }),
  z.object({ kind: z.literal('existing'), worktree: WorktreeSchema }),
  z.object({ kind: z.literal('chosen'), path: z.string(), label: z.string() }),
]);

export type Place = z.infer<typeof PlaceSchema>;

export const DraftLinksSchema = z.object({
  tickets: z.array(
    z.object({
      key: z.string(),
      summary: z.optional(z.string()),
      fromWorktree: z.optional(z.literal(true)),
    }),
  ),
  pulls: z.array(z.string()),
  source: z.optional(PlanningSourceSchema),
});

export type DraftLinks = z.infer<typeof DraftLinksSchema>;

export type LinkRemoval = { kind: 'ticket' | 'pull' | 'source'; value?: string };

export const worktreePull = (pulls: GithubPull[], project: string, branch: string) =>
  pulls.find(
    (pull) =>
      pull.state === 'open' &&
      pull.branch === branch &&
      pull.repository.split('/').at(-1) === repositoryName(project),
  );

export const placeRequest = (project: Pick<Project, 'path'> | undefined, place: Place) => {
  if (place.kind === 'existing' && project) {
    return { folder: project.path, mode: 'worktree' as const, worktree: place.worktree.path };
  }

  if (place.kind === 'chosen') return { folder: place.path, mode: 'folder' as const };

  if (!project) return { mode: 'folder' as const };

  return { folder: project.path, mode: place.kind === 'worktree' ? 'worktree' : 'folder' } as const;
};

export const placeLabel = (place: Place, project?: Pick<Project, 'path'>) => {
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

export const withWorktreeTicket = (links: DraftLinks, key: string | undefined): DraftLinks => {
  const picked = links.tickets.filter((ticket) => !ticket.fromWorktree && ticket.key !== key);

  return { ...links, tickets: key ? [{ key, fromWorktree: true }, ...picked] : picked };
};

export const withLink = (links: DraftLinks, choice: LinkChoice): DraftLinks => {
  const { tickets, pulls } = links;

  if (choice.kind === 'todo' || choice.kind === 'event') {
    return { ...links, source: { kind: choice.kind, id: choice.item.id } };
  }

  if (choice.kind === 'ticket' && !tickets.some(({ key }) => key === choice.key)) {
    const { key, summary } = choice;

    return { ...links, tickets: [...tickets, { key, ...(summary ? { summary } : {}) }] };
  }

  return choice.kind === 'pull' && !pulls.includes(choice.url)
    ? { ...links, pulls: [...pulls, choice.url] }
    : links;
};

export const withoutLink = (links: DraftLinks, { kind, value }: LinkRemoval): DraftLinks => {
  switch (kind) {
    case 'ticket':
      return { ...links, tickets: links.tickets.filter(({ key }) => key !== value) };
    case 'pull':
      return { ...links, pulls: links.pulls.filter((url) => url !== value) };
    case 'source':
      return { ...links, source: undefined };
  }
};

export const requestLinks = (tickets: { key: string; summary?: string }[], pulls: string[]) => {
  const [primary, ...others] = tickets.map(({ key, summary }) => ticketLink(key, summary));
  const [pull, ...morePulls] = pulls;

  return primary || pull
    ? {
        ...(primary ? { linkedTicket: primary } : {}),
        ...(others.length ? { linkedTickets: others } : {}),
        ...(pull ? { pullRequest: pull } : {}),
        ...(morePulls.length ? { pullRequests: morePulls } : {}),
      }
    : undefined;
};

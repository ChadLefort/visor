import { useQuery } from '@tanstack/react-query';
import type { GithubPullChecks } from '@visor/cli-shared/features/github/api';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import type { ListGroup, ListItem } from '@visor/cli-shared/page/ListPane';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { GithubPull, GithubRun } from '@visor/shared/github/github';

import { StateMark } from './job/StateLine';

type GithubItem = ListItem &
  ({ kind: 'pull'; pull: GithubPullChecks } | { kind: 'run'; run: GithubRun });

const STANDING: Record<GithubPull['standing'], [icon: string, color: CliColor]> = {
  attention: [icons.warning, 'error'],
  ready: [icons.checkmark, 'success'],
  waiting: [icons.circle, 'info'],
  draft: [icons.circle, 'muted'],
  closed: [icons.dash, 'muted'],
};

const REVIEWING: Record<GithubPull['reviewStanding'], [icon: string, color: CliColor]> = {
  ready: [icons.question, 'blue'],
  attention: [icons.warning, 'warn'],
  closed: [icons.dash, 'muted'],
};

const Mark = ({ look: [icon, color] }: { look: [icon: string, color: CliColor] }) => {
  const hex = useHex();

  return <span fg={hex[color]}>{icon}</span>;
};

const pullItem = (pull: GithubPullChecks, own: boolean): GithubItem => {
  const { number, title, standing, reviewStanding } = pull.pull;

  return {
    kind: 'pull',
    id: `pull ${number}`,
    mark: <Mark look={own ? STANDING[standing] : REVIEWING[reviewStanding]} />,
    title,
    note: `#${number}`,
    pull,
  };
};

const runItem = (run: GithubRun): GithubItem => ({
  kind: 'run',
  id: `run ${run.id}`,
  mark: <StateMark state={run.state} />,
  title: run.workflow,
  about: run.branch,
  note: relativeTime(run.createdAt),
  run,
});

type Read<T> = { data?: T[]; error: Error | null };

const saying = <T,>({ data, error }: Read<T>, none: string) => {
  if (error) return { text: error.message, failed: true };

  if (!data) return { text: 'Reading...' };

  return data.length ? undefined : { text: none };
};

export const useGithubList = (repo: string | undefined): ListGroup<GithubItem>[] => {
  const queries = useGithubQueries();
  const enabled = repo !== undefined;
  const reviews = useQuery({ ...queries.reviews(repo ?? ''), enabled });
  const mine = useQuery({ ...queries.mine(repo ?? ''), enabled });
  const runs = useQuery({ ...queries.runs(repo ?? ''), enabled });

  return [
    {
      id: 'reviews',
      label: 'Needs your review',
      icon: icons.eye,
      iconColor: 'blue',
      items: (reviews.data ?? []).map((pull) => pullItem(pull, false)),
      says: saying(reviews, 'Nothing waits for you.'),
    },
    {
      id: 'mine',
      label: 'Yours',
      icon: icons.pullRequest,
      iconColor: 'success',
      items: (mine.data ?? []).map((pull) => pullItem(pull, true)),
      says: saying(mine, 'No open pull requests.'),
    },
    {
      id: 'runs',
      label: 'Actions',
      icon: icons.bolt,
      iconColor: 'warn',
      items: (runs.data ?? []).map(runItem),
      says: saying(runs, 'Nothing has run lately.'),
    },
  ];
};

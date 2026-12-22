import { useBrowse } from '@visor/cli-shared/chat/backend/useBrowse';
import { useOpenView } from '@visor/cli-shared/chat/backend/useOpenLink';
import { Prose } from '@visor/cli-shared/chat/code/Prose';
import type { GithubPullChecks, GithubPullPage } from '@visor/cli-shared/features/github/api';
import { replaceGithubEmojis } from '@visor/cli-shared/features/github/github-emoji';
import { relativeTime } from '@visor/cli-shared/features/github/relative-time';
import { stripHtml } from '@visor/cli-shared/features/github/strip-html';
import { Message } from '@visor/cli-shared/page/Message';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { SectionHeading } from '@visor/cli-shared/page/SectionHeading';
import { checksByWorkflow } from '@visor/shared/ci/checks';
import type { GithubCheck } from '@visor/shared/github/github';

import { JobLog } from '../job/JobLog';
import { StateLine, StateWord } from '../job/StateLine';

const githubText = (text: string) => replaceGithubEmojis(stripHtml(text)).trim();

const passed = (checks: readonly GithubCheck[]) =>
  `${checks.filter(({ state }) => state === 'passed').length} of ${checks.length} passed`;

const useCheckRow = (repo: string) => {
  const openView = useOpenView();
  const browse = useBrowse();

  return (check: GithubCheck): PageRow => {
    const { name, workflow, state, jobId, url } = check;

    const row = {
      id: `check ${jobId ?? `${workflow} ${name}`}`,
      start: <StateLine state={state} name={name} about={workflow} />,
      end: <StateWord state={state} />,
    };

    if (jobId === undefined) return { ...row, run: url ? () => browse(url) : undefined };

    const wholeLog = () => openView({ name: 'github-log-viewer', repo, jobId, jobName: name });

    return {
      ...row,
      inside: <JobLog repo={repo} job={jobId} />,
      moves: [{ key: 'v', label: 'Whole log', run: wholeLog }],
    };
  };
};

const describedBy = ({ body }: GithubPullPage) =>
  githubText(body) ? <Prose text={githubText(body)} /> : <Says text="No description." />;

type OverviewOptions = {
  repo: string;
  checks: GithubPullChecks['checks'];
  detail?: GithubPullPage;
  error: Error | null;
};

export const useOverviewRows = ({ repo, checks, detail, error }: OverviewOptions): PageRow[] => {
  const checkRow = useCheckRow(repo);

  const waiting = error ? (
    <Says text={error.message} failed />
  ) : (
    <Says text="Reading the description..." />
  );

  const comments = detail?.comments ?? [];

  return [
    { id: 'body', start: detail ? describedBy(detail) : waiting },
    ...(checks.length
      ? [
          {
            id: 'checks',
            spaced: true,
            start: <SectionHeading label="Checks" note={passed(checks)} />,
          },
          ...checksByWorkflow(checks).flatMap((group) => group.checks.map(checkRow)),
        ]
      : []),
    ...(comments.length
      ? [
          {
            id: 'conversation',
            spaced: true,
            start: <SectionHeading label="Conversation" note={String(comments.length)} />,
          },
        ]
      : []),
    ...comments.map(({ author, createdAt, body }, index) => ({
      id: `comment ${index}`,
      spaced: true,
      start: <Message author={author} when={relativeTime(createdAt)} text={githubText(body)} />,
    })),
  ];
};

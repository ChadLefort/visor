import { useQuery } from '@tanstack/react-query';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import { Output } from '@visor/cli-shared/page/Output';
import { Says } from '@visor/cli-shared/page/Says';

import { GithubLogLines } from '../GithubLogContent';
import { githubLogLines, logExcerpt } from '../log-viewer/logic';

type JobLogProps = { repo: string; job: number };

const Lines = ({ repo, job }: JobLogProps) => {
  const { data, error } = useQuery(useGithubQueries().log(repo, job));

  if (error) return <Says text={error.message} failed />;

  if (data === undefined) return <Says text="Reading the log..." />;

  const lines = logExcerpt(githubLogLines(data));

  return lines.length ? <GithubLogLines lines={lines} /> : <Says text="The log is empty." />;
};

export const JobLog = (job: JobLogProps) => (
  <Output>
    <Lines {...job} />
  </Output>
);

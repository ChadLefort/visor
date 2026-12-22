import { Line } from '@visor/cli-shared/components/Line';
import { Spin } from '@visor/cli-shared/components/Spin';
import type { RowGroup } from '@visor/cli-shared/page/groups';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import type { Job } from './job';

const JobMark = ({ doing, error }: Job) => {
  const hex = useHex();

  if (doing) return <Spin color={hex.primary} />;

  return (
    <span fg={error ? hex.error : hex.success}>{error ? icons.warning : icons.checkmark}</span>
  );
};

const JobName = ({ job }: { job: Job }) => {
  const hex = useHex();

  return (
    <Line fg={hex.text}>
      <JobMark {...job} />
      {`  ${job.label}`}
    </Line>
  );
};

const JobOutput = ({ lines, error }: Job) => (
  <box flexDirection="column" paddingX={1}>
    {error && <Says text={error} failed />}
    {lines.length > 0 && <Says text={lines.join('\n')} />}
  </box>
);

export const jobGroup = (job: Job): RowGroup => {
  const { label, doing, lines, error } = job;

  return {
    id: 'job',
    label: 'Progress',
    icon: icons.clock,
    iconColor: 'primary',
    rows: [
      {
        id: `job ${label}`,
        start: <JobName job={job} />,
        end: <Says text={doing ?? (error ? 'Failed' : 'Done')} failed={error !== undefined} />,
        inside: lines.length || error ? <JobOutput {...job} /> : undefined,
        opened: error !== undefined,
      },
    ],
  };
};

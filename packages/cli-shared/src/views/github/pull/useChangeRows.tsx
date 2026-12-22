import { useQuery } from '@tanstack/react-query';
import { Patch } from '@visor/cli-shared/chat/code/Patch';
import { patchFiles } from '@visor/cli-shared/chat/code/patch-files';
import type { PatchFile } from '@visor/cli-shared/chat/code/patch-files';
import { Line } from '@visor/cli-shared/components/Line';
import { useGithubQueries } from '@visor/cli-shared/features/github/queries';
import type { PageRow } from '@visor/cli-shared/page/rows';
import { Says } from '@visor/cli-shared/page/Says';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

const FileName = ({ file: { path, from } }: { file: PatchFile }) => {
  const hex = useHex();

  return (
    <Line fg={hex.text}>
      <span fg={hex.orange}>{icons.pencil}</span>
      {`  ${path}`}
      {from && <span fg={hex.muted}>{`  from ${from}`}</span>}
    </Line>
  );
};

const FileCount = ({ file: { added, removed } }: { file: PatchFile }) => {
  const hex = useHex();

  return (
    <text>
      <span fg={hex.success}>{`+${added}`}</span>
      <span fg={hex.error}>{` −${removed}`}</span>
    </text>
  );
};

const FileDiff = ({ file: { path, patch, binary, added, removed } }: { file: PatchFile }) => {
  if (binary) return <Says text="A binary file, which a terminal can't show." />;

  if (!patch || added + removed === 0) return <Says text="Only the name or the mode changed." />;

  return <Patch patch={patch} path={path} />;
};

type ChangeOptions = { repo: string; number: number; shown: boolean };

export const useChangeRows = ({ repo, number, shown }: ChangeOptions): PageRow[] => {
  const { data, error } = useQuery({ ...useGithubQueries().diff(repo, number), enabled: shown });

  if (error) return [{ id: 'error', start: <Says text={error.message} failed /> }];

  if (data === undefined) return [{ id: 'reading', start: <Says text="Reading the changes..." /> }];

  const files = patchFiles(data);

  if (!files.length) return [{ id: 'none', start: <Says text="No files changed." /> }];

  return files.map((file, index) => ({
    id: `file ${file.path}`,
    start: <FileName file={file} />,
    end: <FileCount file={file} />,
    inside: <FileDiff file={file} />,
    opened: index === 0,
  }));
};

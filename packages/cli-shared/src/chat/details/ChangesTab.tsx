import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import type { NamedDiffScope } from '@visor/shared/git/diff-scopes';
import { useState } from 'react';

import { useChat } from '../screen/store';
import { PanelList } from './PanelList';
import type { PatchFile } from './patch-files';
import { useWorkspaceDiff } from './workspace-diff';

const SCOPES = [
  { id: 'working', label: 'Uncommitted', empty: 'Nothing uncommitted.' },
  { id: 'branch', label: 'Against main', empty: 'Nothing differs from main.' },
] as const satisfies { id: NamedDiffScope; label: string; empty: string }[];

const FileName = ({ path, width }: { path: string; width: number }) => {
  const hex = useHex();
  const slash = path.lastIndexOf('/');
  const name = path.slice(slash + 1);
  const folder = path.slice(0, Math.max(0, slash));
  const room = width - name.length - 2;

  return (
    <Line fg={hex.text}>
      {name}
      <span fg={hex.muted}>
        {folder && room > 3
          ? `  ${folder.length > room ? `…${folder.slice(folder.length - room + 1)}` : folder}`
          : ''}
      </span>
    </Line>
  );
};

export const FileStats = ({ file }: { file: PatchFile }) => {
  const hex = useHex();

  return (
    <text flexShrink={0}>
      {file.added > 0 && <span fg={hex.success}>{`+${file.added}`}</span>}
      {file.removed > 0 && <span fg={hex.error}>{` −${file.removed}`}</span>}
      {file.from && <span fg={hex.muted}> moved</span>}
      {file.binary && <span fg={hex.muted}> binary</span>}
      {!file.binary && file.patch === undefined && (
        <span fg={hex.success}>{`${icons.plus} new`}</span>
      )}
    </text>
  );
};

type ChangesTabProps = { chat: string; turn: string; width: number };

const STATS_WIDTH = 12;

export const ChangesTab = ({ chat, turn, width }: ChangesTabProps) => {
  const hex = useHex();
  const openDiff = useChat((state) => state.openDiff);
  const [{ id: scope, label, empty }, setScope] = useState<(typeof SCOPES)[number]>(SCOPES[0]);
  const { data, error, isPending } = useWorkspaceDiff(chat, scope, turn);
  const next = () => setScope(SCOPES.find(({ id }) => id !== scope) ?? SCOPES[0]);

  const note = () => {
    if (isPending) return 'Reading the changes...';

    if (error) return error.message;

    if (data.reason) return data.reason;

    return data.files.length ? undefined : empty;
  };

  return (
    <>
      <text paddingX={1} onMouseUp={press(next)}>
        <span fg={hex.secondary}>{label}</span>
        <span fg={hex.muted}>{'  s switches'}</span>
      </text>
      <PanelList
        note={note()}
        onKey={(key) => {
          if (key === 's') next();

          return key === 's';
        }}
        rows={(data?.files ?? []).map((file) => ({
          id: file.path,
          start: <FileName path={file.path} width={width - STATS_WIDTH} />,
          end: <FileStats file={file} />,
          run: () => openDiff({ scope, path: file.path }),
        }))}
      />
    </>
  );
};

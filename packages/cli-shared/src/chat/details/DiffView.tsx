import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import { useRef, useState } from 'react';

import { CommitAbout } from '../history/CommitAbout';
import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { ReviewedPatch } from '../review/ReviewedPatch';
import { useReview } from '../review/useReview';
import { useChat } from '../screen/store';
import type { OpenDiff } from '../screen/store';
import { scrollbar } from '../window/scrollbar';
import { FileStats } from './FileStats';
import type { PatchFile } from './patch-files';
import { BINARY_NOTE, useCommitFiles, useFilePatch, useWorkspaceDiff } from './workspace-diff';

type DiffKeysOptions = {
  moves: Record<string, () => void>;
  step: (by: number) => void;
  close: () => void;
  hunks?: () => void;
};

const useDiffKeys = ({ moves, step, close, hunks }: DiffKeysOptions) => {
  const keys: Record<string, () => void> = {
    ...moves,
    J: () => step(1),
    L: () => step(1),
    K: () => step(-1),
    H: () => step(-1),
    q: close,
    escape: close,
    ...(hunks ? { S: hunks } : {}),
  };

  usePaneKeys('transcript', (event) => {
    const run = keys[keyName(event)];

    run?.();

    return run !== undefined;
  });
};

type DiffTitleProps = {
  name?: string;
  file?: PatchFile;
  at: number;
  count: number;
  onClose: () => void;
  onComment?: () => void;
};

export const DiffTitle = ({
  name = 'Changes',
  file,
  at,
  count,
  onClose,
  onComment,
}: DiffTitleProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      gap={2}
      paddingX={1}
      flexShrink={0}
      border={['bottom']}
      borderColor={hex.border}
    >
      <Line fg={hex.text} attributes={TextAttributes.BOLD} onMouseUp={press(onClose)}>
        <span fg={hex.muted}>← </span>
        {name}
      </Line>
      <box flexDirection="row" gap={2} flexShrink={0}>
        {onComment && (
          <text fg={hex.muted} onMouseUp={press(onComment)}>
            <span fg={hex.blue}>r</span>
            {' Comment'}
          </text>
        )}
        {file && <FileStats file={file} />}
        {at >= 0 && count > 1 && <text fg={hex.muted}>{`${at + 1} of ${count}`}</text>}
      </box>
    </box>
  );
};

type DiffViewProps = { chat: string; turn: string; diff: OpenDiff };

const useDiffFiles = ({ chat, turn, diff }: DiffViewProps) => {
  const [chosen, setChosen] = useState(diff.path);
  const { commit, scope } = diff;
  const compared = useWorkspaceDiff(chat, turn, commit ? undefined : scope);
  const committed = useCommitFiles(chat, commit);
  const { data, error, isPending, isPlaceholderData } = commit ? committed : compared;
  const files = data?.files ?? [];

  const at = chosen === undefined ? 0 : files.findIndex(({ path }) => path === chosen);

  const file = files[at];
  const { patch, binary, error: unread } = useFilePatch({ chat, turn, file, commit });

  const note = () => {
    const failed = error ?? unread;

    if (failed) return failed.message;

    if (binary) return BINARY_NOTE;

    if (isPending || (file && patch === undefined)) return 'Reading the changes...';

    if (file) return undefined;

    if (isPlaceholderData) return 'Reading the changes...';

    if (data?.reason) return data.reason;

    return chosen === undefined ? 'Nothing changed.' : `${chosen} has no changes any more.`;
  };

  return {
    files,
    at,
    file,
    name: chosen ?? file?.path,
    patch: binary ? undefined : patch,
    note: note(),
    show: setChosen,
  };
};

export const DiffView = (props: DiffViewProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const openDiff = useChat((state) => state.openDiff);
  const { files, at, file, name, patch, note, show } = useDiffFiles(props);
  const { chat, diff: opened } = props;
  const { scope, commit } = opened;
  const { diff, cursor, keys, comment } = useReview({ chat, scope, path: file?.path, patch, box });

  const step = (by: number) => {
    const next = files[at + by];

    if (!next) return;

    show(next.path);
    box.current?.scrollTo(0);
  };

  const close = () => openDiff(undefined);

  const hunks = () => name && openDiff({ scope, path: name, side: 'unstaged' });

  useDiffKeys({
    moves: keys,
    step,
    close: () => {
      if (!cursor.letGo()) close();
    },
    hunks: scope === DEFAULT_SCOPE ? hunks : undefined,
  });

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <DiffTitle {...{ name, file, at }} count={files.length} onClose={close} onComment={comment} />
      <scrollbox
        ref={box}
        flexGrow={1}
        flexShrink={1}
        focusable={false}
        verticalScrollbarOptions={scrollbar(hex)}
      >
        {note && (
          <text fg={hex.muted} paddingX={1}>
            {note}
          </text>
        )}
        {commit && at === 0 && <CommitAbout chat={chat} id={commit} />}
        {file && patch !== undefined && (
          <ReviewedPatch path={file.path} {...{ patch, diff, cursor }} />
        )}
      </scrollbox>
    </box>
  );
};

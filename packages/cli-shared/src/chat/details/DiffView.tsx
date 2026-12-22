import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useRef, useState } from 'react';
import type { RefObject } from 'react';

import { keyName } from '../keys/key-name';
import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';
import type { OpenDiff } from '../screen/store';
import { Patch } from '../transcript/ToolBody';
import { scrollbar } from '../window/scrollbar';
import { FileStats } from './ChangesTab';
import type { PatchFile } from './patch-files';
import { useFilePatch, useWorkspaceDiff } from './workspace-diff';

type DiffKeysOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  step: (by: number) => void;
  close: () => void;
};

const useDiffKeys = ({ box, step, close }: DiffKeysOptions) => {
  const scrolls: Record<string, () => void> = {
    j: () => box.current?.scrollBy(1),
    down: () => box.current?.scrollBy(1),
    k: () => box.current?.scrollBy(-1),
    up: () => box.current?.scrollBy(-1),
    d: () => box.current?.scrollBy(0.5, 'viewport'),
    'ctrl+d': () => box.current?.scrollBy(0.5, 'viewport'),
    u: () => box.current?.scrollBy(-0.5, 'viewport'),
    'ctrl+u': () => box.current?.scrollBy(-0.5, 'viewport'),
    g: () => box.current?.scrollTo(0),
    G: () => box.current?.scrollTo(Number.POSITIVE_INFINITY),
    J: () => step(1),
    L: () => step(1),
    K: () => step(-1),
    H: () => step(-1),
    q: close,
    escape: close,
  };

  usePaneKeys('transcript', (event) => {
    const run = scrolls[keyName(event)];

    run?.();

    return run !== undefined;
  });
};

type DiffTitleProps = { file?: PatchFile; at: number; count: number; onClose: () => void };

const DiffTitle = ({ file, at, count, onClose }: DiffTitleProps) => {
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
        {file?.path ?? 'Changes'}
      </Line>
      <box flexDirection="row" gap={2} flexShrink={0}>
        {file && <FileStats file={file} />}
        {count > 1 && <text fg={hex.muted}>{`${at + 1} of ${count}`}</text>}
      </box>
    </box>
  );
};

type DiffViewProps = { chat: string; turn: string; diff: OpenDiff };

const useDiffFiles = ({ chat, turn, diff }: DiffViewProps) => {
  const [chosen, setChosen] = useState(diff.path);
  const { data, error, isPending } = useWorkspaceDiff(chat, diff.scope, turn);
  const files = data?.files ?? [];

  const at = Math.max(
    0,
    files.findIndex(({ path }) => path === chosen),
  );

  const file = files[at];
  const { patch, binary, error: unread } = useFilePatch(chat, turn, file);

  const note = () => {
    const failed = error ?? unread;

    if (failed) return failed.message;

    if (binary) return 'A binary file, so there are no lines to show.';

    if (isPending || (file && patch === undefined)) return 'Reading the changes...';

    return file ? undefined : (data?.reason ?? 'Nothing changed.');
  };

  return { files, at, file, patch: binary ? undefined : patch, note: note(), show: setChosen };
};

export const DiffView = (props: DiffViewProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const openDiff = useChat((state) => state.openDiff);
  const { files, at, file, patch, note, show } = useDiffFiles(props);

  const step = (by: number) => {
    const next = files[at + by];

    if (!next) return;

    show(next.path);
    box.current?.scrollTo(0);
  };

  const close = () => openDiff(undefined);

  useDiffKeys({ box, step, close });

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <DiffTitle file={file} at={at} count={files.length} onClose={close} />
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
        {file && patch !== undefined && <Patch patch={patch} path={file.path} />}
      </scrollbox>
    </box>
  );
};

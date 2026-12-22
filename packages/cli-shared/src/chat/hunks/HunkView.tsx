import type { ScrollBoxRenderable } from '@opentui/core';
import { Patch } from '@visor/cli-shared/code/Patch';
import { Hints } from '@visor/cli-shared/components/Hints';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { STEPS, withoutHints } from '@visor/cli-shared/navigation/moves';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { moveToStop } from '@visor/cli-shared/navigation/next-stop';
import { scrollKeys } from '@visor/cli-shared/navigation/scroll-keys';
import { useHex } from '@visor/cli-shared/theme/colors';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import { changeOffers, SIDE_NAMES } from '@visor/shared/git/change-offers';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import { hunkAsPatch } from '@visor/shared/git/git';
import type { GitHunk } from '@visor/shared/git/git';
import { useRef, useState } from 'react';
import type { RefObject } from 'react';

import { DiffTitle } from '../details/DiffView';
import { closeMoves, fileMoves } from '../details/file-moves';
import { BINARY_NOTE, useSideDiff } from '../details/workspace-diff';
import type { ChangedFile } from '../git/changed-files';
import type { Git } from '../git/useGit';
import { usePaneMoves } from '../keys/keys';
import { leaderMove } from '../keys/moves';
import { useChatStore } from '../screen/store';
import { hunkMoves, wholeMoves } from './hunk-moves';

type HunkViewProps = {
  chat: string;
  turn: string;
  path: string;
  side: ChangedFile['side'];
  git: Git;
  width: number;
};

const SIDE_WIDTH = 12;

const hunkId = (index: number) => `hunk-${index}`;

type HunkKeysOptions = {
  box: RefObject<ScrollBoxRenderable | null>;
  count: number;
  at: number;
  select: (at: number) => void;
  moves: readonly Move[];
  step: (by: number) => void;
  close: () => void;
};

const useHunkKeys = ({ box, count, at, select, moves, step, close }: HunkKeysOptions) => {
  const move = (by: 1 | -1) => () => {
    const view = box.current;

    if (!view) return;

    const stops = Array.from({ length: count }, (_, index) => hunkId(index));
    const next = moveToStop(view, { stops, current: hunkId(at), by });

    if (next) select(stops.indexOf(next));
  };

  const scrolls: Record<string, () => void> = {
    ...scrollKeys(box),
    j: move(1),
    down: move(1),
    k: move(-1),
    up: move(-1),
  };

  usePaneMoves(
    'transcript',
    (state) => [
      ...closeMoves(close),
      STEPS,
      ...fileMoves(step),
      ...withoutHints(moves),
      leaderMove(state),
    ],
    (event) => {
      const key = keyName(event);

      scrolls[key]?.();

      return Object.hasOwn(scrolls, key);
    },
  );
};

type HunkProps = {
  hunk: GitHunk;
  head: string;
  path: string;
  moves: readonly Move[];
  index: number;
  lit: boolean;
  onSelect: () => void;
};

const Hunk = ({ hunk, head, path, moves, index, lit, onSelect }: HunkProps) => {
  const hex = useHex();

  return (
    <box id={hunkId(index)} flexDirection="column" flexShrink={0} marginBottom={1}>
      <box
        flexDirection="row"
        justifyContent="space-between"
        gap={2}
        paddingX={1}
        backgroundColor={lit ? hex.focusBg : undefined}
        onMouseUp={press(onSelect)}
      >
        <Line fg={lit ? hex.text : hex.muted}>{hunk.header}</Line>
        <box flexDirection="row" gap={2} flexShrink={0}>
          {moves.map(({ key, label, run }) => (
            <text key={key} fg={hex.secondary} onMouseUp={press(run)}>
              {label}
            </text>
          ))}
        </box>
      </box>
      <Patch patch={hunkAsPatch(head, hunk)} path={path} />
    </box>
  );
};

const HunkTitle = ({ path, side, git, width, moves }: HunkViewProps & { moves: Move[] }) => {
  const hex = useHex();
  const store = useChatStore();
  const files = git.status?.[side] ?? [];
  const at = files.findIndex((each) => each.path === path);
  const { added = 0, removed = 0 } = files[at] ?? {};

  return (
    <>
      <DiffTitle
        name={path}
        file={{ path, added, removed, binary: false }}
        at={at}
        count={files.length}
        onClose={() => store.getState().openDiff(undefined)}
      />
      <box flexDirection="row" flexShrink={0} paddingLeft={1} paddingBottom={1}>
        <text fg={hex.blue} flexShrink={0}>
          {SIDE_NAMES[side]}
        </text>
        <Hints hints={moves} width={width - SIDE_WIDTH} />
      </box>
    </>
  );
};

const useHunks = (props: HunkViewProps, empty: string) => {
  const { data, error, isPending } = useSideDiff(props);

  const note = () => {
    if (isPending) return 'Reading the changes...';

    if (error) return error.message;

    if (data.binary) return BINARY_NOTE;

    return data.hunks.length ? undefined : empty;
  };

  return { note: note(), head: data?.head ?? '', hunks: data?.binary ? [] : (data?.hunks ?? []) };
};

const usePlaces = ({ path, side, git }: HunkViewProps) => {
  const store = useChatStore();

  const show = (next: string, on: HunkViewProps['side']) =>
    store.getState().openDiff({ scope: DEFAULT_SCOPE, path: next, side: on });

  const step = (by: number) => {
    const files = git.status?.[side] ?? [];
    const next = files[files.findIndex((each) => each.path === path) + by];

    if (next) show(next.path, side);
  };

  return { show, step, close: () => store.getState().openDiff(undefined) };
};

export const HunkView = (props: HunkViewProps) => {
  const { path, side, git } = props;
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const [chosen, setChosen] = useState(0);
  const offers = changeOffers({ status: git.status, path, side });
  const { note, head, hunks } = useHunks(props, offers.empty);
  const at = Math.max(0, Math.min(chosen, hunks.length - 1));

  const { show, step, close } = usePlaces(props);

  const moves = [
    ...hunkMoves(git, offers, hunks[at]?.id),
    ...wholeMoves({ git, offers, side, turn: (other) => show(path, other) }),
  ];

  useHunkKeys({
    box,
    count: hunks.length,
    at,
    select: setChosen,
    moves,
    step,
    close,
  });

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <HunkTitle {...props} moves={moves} />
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
        {hunks.map((hunk, index) => (
          <Hunk
            key={hunk.id}
            {...{ hunk, head, path, index }}
            moves={hunkMoves(git, offers, hunk.id)}
            lit={index === at}
            onSelect={() => setChosen(index)}
          />
        ))}
      </scrollbox>
    </box>
  );
};

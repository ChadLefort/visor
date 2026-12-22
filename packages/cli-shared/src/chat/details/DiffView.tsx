import { TextAttributes } from '@opentui/core';
import type { ScrollBoxRenderable } from '@opentui/core';
import type { PatchFile } from '@visor/cli-shared/code/patch-files';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { STEPS, withoutHints } from '@visor/cli-shared/navigation/moves';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { scrollbar } from '@visor/cli-shared/theme/scrollbar';
import type { Ticket } from '@visor/shared/chats/ticket';
import { DEFAULT_SCOPE } from '@visor/shared/git/diff-scopes';
import { useRef } from 'react';

import { usePaneMoves } from '../keys/keys';
import { leaderMove } from '../keys/moves';
import { LeftOutCards, ReviewedPatch } from '../review/ReviewedPatch';
import { useReview } from '../review/useReview';
import { useChat } from '../screen/store';
import type { OpenDiff } from '../screen/store';
import { useViewed } from '../viewed/useViewed';
import type { Viewed } from '../viewed/useViewed';
import { CommitAbout } from './CommitAbout';
import { closeMoves, fileMoves } from './file-moves';
import { FileStats } from './FileStats';
import { BINARY_NOTE, useCommitFiles, useFilePatch, useWorkspaceDiff } from './workspace-diff';

type DiffTitleProps = {
  name?: string;
  file?: PatchFile;
  at: number;
  count: number;
  onClose: () => void;
  moves?: readonly Move[];
  viewed?: { here: boolean; count: number };
};

export const DiffTitle = ({
  name = 'Changes',
  file,
  at,
  count,
  onClose,
  moves,
  viewed,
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
        {moves?.map(({ key, label, run }) => (
          <text key={key} fg={hex.muted} onMouseUp={press(run)}>
            <span fg={hex.blue}>{key}</span>
            {` ${label}`}
          </text>
        ))}
        {file && <FileStats file={file} />}
        {at >= 0 && count > 1 && <text fg={hex.muted}>{`${at + 1} of ${count}`}</text>}
        {viewed && viewed.count > 0 && (
          <text fg={viewed.here ? hex.info : hex.muted}>{`${icons.eye} ${viewed.count}`}</text>
        )}
      </box>
    </box>
  );
};

type DiffViewProps = { ticket: Ticket; turn: string; diff: OpenDiff };

const useDiffFiles = ({ ticket: { key: chat }, turn, diff }: DiffViewProps) => {
  const { path: chosen, commit, scope } = diff;
  const compared = useWorkspaceDiff(chat, turn, commit ? undefined : scope);
  const committed = useCommitFiles(chat, commit);
  const { data, error, isPending, isPlaceholderData } = commit ? committed : compared;
  const files = data?.files ?? [];

  const at = chosen === undefined ? 0 : files.findIndex(({ path }) => path === chosen);

  const file = files[at];
  const { patch, binary, error: unread } = useFilePatch({ chat, turn, file, commit });

  const failed = error ?? unread;

  const reading =
    !failed && (isPending || isPlaceholderData || (file && !binary && patch === undefined));

  const note = () => {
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
    reading: Boolean(reading),
  };
};

type PlacesOptions = { files: readonly PatchFile[]; at: number; opened: OpenDiff };

const usePlaces = ({ files, at, opened: { scope, commit } }: PlacesOptions) => {
  const openDiff = useChat((state) => state.openDiff);

  return {
    step: (by: number) => {
      const next = files[at + by];

      if (next) openDiff({ scope, commit, path: next.path });
    },
    close: () => openDiff(undefined),
  };
};

type DiffMovesOptions = {
  opened: OpenDiff;
  name?: string;
  viewed: Viewed;
  review: Pick<ReturnType<typeof useReview>, 'cursor' | 'lines' | 'moves'>;
  step: (by: number) => void;
  close: () => void;
};

const useDiffMoves = ({
  opened: { scope },
  name,
  viewed,
  review,
  step,
  close,
}: DiffMovesOptions) => {
  const { cursor, lines, moves } = review;
  const openDiff = useChat((state) => state.openDiff);

  const letGo = () => {
    if (!cursor.letGo()) close();
  };

  const hunks = (path: string): Move => ({
    key: 'S',
    label: 'Hunks',
    run: () => openDiff({ scope, path, side: 'unstaged' }),
  });

  usePaneMoves(
    'transcript',
    (state) => [
      ...closeMoves(letGo),
      STEPS,
      ...(lines.length ? [{ key: 'v', label: 'Pick lines', run: cursor.pick }] : []),
      ...withoutHints([...moves, ...(cursor.cardIn(state)?.moves ?? [])]),
      { key: 'N', run: cursor.step(-1) },
      ...viewed.moves(state, name),
      ...fileMoves(step),
      ...(name && scope === DEFAULT_SCOPE ? [hunks(name)] : []),
      leaderMove(state),
    ],
    (event) => {
      const key = keyName(event);

      cursor.moves[key]?.();

      return Object.hasOwn(cursor.moves, key);
    },
  );
};

export const DiffView = (props: DiffViewProps) => {
  const hex = useHex();
  const box = useRef<ScrollBoxRenderable>(null);
  const { files, at, file, name, patch, note, reading } = useDiffFiles(props);
  const { ticket, diff: opened } = props;
  const { scope, commit } = opened;

  const { pieces, cursor, cards, lines, moves } = useReview({
    ticket,
    scope,
    commit,
    path: name,
    patch,
    reading,
    box,
  });

  const viewed = useViewed(files);
  const { step, close } = usePlaces({ files, at, opened });

  useDiffMoves({ opened, name, viewed, review: { cursor, lines, moves }, step, close });

  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1}>
      <DiffTitle
        {...{ name, file, at, moves }}
        count={files.length}
        onClose={close}
        viewed={{ here: viewed.has(name), count: viewed.count }}
      />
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
        {commit && at === 0 && <CommitAbout chat={ticket.key} id={commit} />}
        <LeftOutCards cards={cards.leftOut} cursor={cursor} />
        {file && patch !== undefined && (
          <ReviewedPatch
            path={file.path}
            cards={cards.placed}
            {...{ patch, pieces, cursor, lines }}
          />
        )}
      </scrollbox>
    </box>
  );
};

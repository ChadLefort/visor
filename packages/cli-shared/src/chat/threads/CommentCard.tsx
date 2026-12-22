import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import type { Move } from '@visor/cli-shared/navigation/moves';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import type { DiffCard, ShownReply } from './diff-cards';

const Reply = ({ by, text, status }: ShownReply) => {
  const hex = useHex();

  return (
    <box flexDirection="column" flexShrink={0} paddingLeft={2} marginTop={1}>
      <Line fg={by === 'agent' ? hex.primary : hex.info}>
        {by === 'agent' ? 'Visor' : 'You'}
        {status && <span fg={hex.muted}>{`  ${status}`}</span>}
      </Line>
      <Prose text={text} />
    </box>
  );
};

const Moves = ({ moves, lit }: { moves: readonly Move[]; lit: boolean }) => {
  const hex = useHex();

  return (
    <box flexDirection="row" flexWrap="wrap" columnGap={2} flexShrink={0}>
      {moves.map(({ key, label, run }) => (
        <text key={key} fg={hex.muted} flexShrink={0} onMouseUp={press(run)}>
          {lit && (
            <span fg={hex.blue} attributes={TextAttributes.BOLD}>
              {`${key} `}
            </span>
          )}
          {label}
        </text>
      ))}
    </box>
  );
};

type CommentCardProps = {
  card: DiffCard;
  lit: boolean;
  onSelect: () => void;
  onPlaced?: () => void;
};

export const CommentCard = ({ card, lit, onSelect, onPlaced }: CommentCardProps) => {
  const hex = useHex();
  const { id, by, label, status, text, resolved, replies, moves } = card;
  const color = by === 'agent' ? hex.primary : hex.info;

  return (
    <box
      id={id}
      flexDirection="column"
      flexShrink={0}
      marginLeft={2}
      paddingX={1}
      border={['left']}
      borderColor={lit ? hex.blue : hex.border}
      backgroundColor={lit ? hex.focusBg : undefined}
      onMouseUp={press(onSelect)}
      onSizeChange={onPlaced}
    >
      <Line fg={hex.muted}>
        <span fg={resolved ? hex.muted : color}>{by === 'agent' ? icons.robot : icons.chat}</span>
        <span fg={hex.secondary}>{`  ${label}`}</span>
        {status && `  ${status}`}
      </Line>
      <Prose text={text} quiet={resolved} />
      {replies.map((reply) => (
        <Reply key={reply.id} {...reply} />
      ))}
      <Moves moves={moves} lit={lit} />
    </box>
  );
};

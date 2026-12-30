import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

import type { Offer } from './useOffer';

type SuggestedRepliesProps = {
  offer: Offer;
  chosen: string;
  onSend: (reply: string) => void;
};

export const SuggestedReplies = ({ offer, chosen, onSend }: SuggestedRepliesProps) => {
  const hex = useHex();
  const { question, replies, dismiss } = offer;

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      paddingX={1}
    >
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <text fg={hex.info} wrapMode="word" flexShrink={1}>
          {`${icons.question}  ${question ?? 'Suggested replies'}`}
          <span fg={hex.blue}>{'  tab'}</span>
          <span fg={hex.muted}> Pick</span>
        </text>
        <text fg={hex.muted} flexShrink={0} onMouseUp={press(dismiss)}>
          <span fg={hex.blue}>ctrl+x</span>
          {' Dismiss'}
        </text>
      </box>
      <box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {replies.map((reply) => (
          <text
            key={reply}
            fg={reply === chosen ? hex.panel : hex.text}
            bg={reply === chosen ? hex.primary : hex.focusBg}
            onMouseUp={press(() => onSend(reply))}
          >
            {` ${reply} `}
          </text>
        ))}
      </box>
    </box>
  );
};

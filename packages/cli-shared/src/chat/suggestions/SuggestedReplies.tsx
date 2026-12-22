import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';

type SuggestedRepliesProps = {
  question?: string;
  replies: readonly string[];
  chosen: string;
  onSend: (reply: string) => void;
};

export const SuggestedReplies = ({ question, replies, chosen, onSend }: SuggestedRepliesProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="column"
      flexShrink={0}
      border={['top']}
      borderColor={hex.border}
      paddingX={1}
    >
      <text fg={hex.info} wrapMode="word">
        {`${icons.question}  ${question ?? 'Suggested replies'}`}
        <span fg={hex.muted}>{'  tab'}</span>
      </text>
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

import { TextAttributes } from '@opentui/core';
import { Prose } from '@visor/cli-shared/code/Prose';
import { Line } from '@visor/cli-shared/components/Line';
import { press } from '@visor/cli-shared/components/press';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { CLAUDE_ARTIFACT_HOST } from '@visor/shared/chats/artifacts';
import { couldNotStartOn, startedOn } from '@visor/shared/chats/hand-offs';
import type { HandOff } from '@visor/shared/chats/hand-offs';

import { useLinked } from '../runs/useInstances';
import { cardOpens } from './cards';
import type { Card } from './cards';
import { useRetryHandOff } from './useOpenCard';

type FailedProps = {
  handOff: HandOff;
  selected: boolean;
  onRetry: () => void;
};

const useInstanceName = (instance?: HandOff['instance']) => {
  const { mentioned } = useLinked(instance !== undefined);

  return mentioned.find(({ url }) => url === instance?.url)?.name ?? instance?.name ?? '';
};

const FailedHandOff = ({ handOff, selected, onRetry }: FailedProps) => {
  const hex = useHex();
  const retry = useRetryHandOff();
  const { id, model, instance, error = '' } = handOff;
  const name = useInstanceName(instance);

  return (
    <box flexDirection="column" backgroundColor={selected ? hex.focusBg : undefined}>
      <text fg={hex.error} wrapMode="word">
        {`${icons.warning}  ${couldNotStartOn(handOff)} ${name}: ${error}`}
      </text>
      <box flexDirection="row" flexWrap="wrap" columnGap={3} paddingLeft={3}>
        <text fg={hex.primary} attributes={TextAttributes.BOLD} onMouseUp={press(onRetry)}>
          Try again
        </text>
        {model && (
          <text fg={hex.primary} onMouseUp={press(() => retry(id, true))}>
            {`Use ${name}'s default model`}
            <span fg={hex.blue}>{'  m'}</span>
          </text>
        )}
      </box>
    </box>
  );
};

type LinkRowProps = {
  icon: string;
  color: CliColor;
  about: string;
  title: string;
  selected: boolean;
  onPress?: () => void;
};

const LinkRow = ({ icon, color, about, title, selected, onPress }: LinkRowProps) => {
  const hex = useHex();

  return (
    <box
      flexDirection="row"
      justifyContent="space-between"
      gap={2}
      backgroundColor={selected ? hex.focusBg : undefined}
      onMouseUp={onPress && press(onPress)}
    >
      <Line fg={hex.muted}>
        <span fg={hex[color]}>{`${icon}  `}</span>
        <span fg={selected ? hex.primary : hex.text} attributes={TextAttributes.BOLD}>
          {title}
        </span>
        {`  ${about}`}
      </Line>
      {onPress && (
        <text fg={hex.muted} flexShrink={0}>
          →
        </text>
      )}
    </box>
  );
};

type CardRowProps = {
  card: Card;
  selected: boolean;
  onPress: () => void;
};

const StartedChat = ({
  chat: { summary, instance, continued },
  selected,
  onPress,
}: Omit<CardRowProps, 'card'> & Pick<Extract<Card, { kind: 'chat' }>, 'chat'>) => {
  const name = useInstanceName(instance);
  const where = `${startedOn(continued)} ${name}`;

  return (
    <LinkRow
      icon={icons.chat}
      color="info"
      title={summary}
      about={instance ? where : 'Started a chat'}
      {...{ selected, onPress }}
    />
  );
};

export const CardRow = ({ card, selected, onPress }: CardRowProps) => {
  const hex = useHex();

  switch (card.kind) {
    case 'failed':
      return <FailedHandOff handOff={card.handOff} selected={selected} onRetry={onPress} />;
    case 'chat':
      return <StartedChat chat={card.chat} {...{ selected, onPress }} />;
    case 'artifact':
      return (
        <LinkRow
          icon={icons.log}
          color="purple"
          title={card.title}
          about={card.about}
          selected={selected}
          onPress={cardOpens(card) ? onPress : undefined}
        />
      );
    case 'link':
      return (
        <LinkRow
          icon={icons.log}
          color="purple"
          title={card.title}
          about={CLAUDE_ARTIFACT_HOST}
          {...{ selected, onPress }}
        />
      );
    case 'voice':
      return (
        <box flexDirection="column">
          <text fg={hex.muted}>Voice note</text>
          <Prose text={card.words} />
        </box>
      );
  }
};

import { TextAttributes } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { press } from '@visor/cli-shared/components/press';
import { useToast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { PI_FORK_WORDS } from '@visor/shared/chats/pi-handoff';

import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';
import { usePiFork } from './usePiFork';

const WIDTH = 78;

const CLOSES: ReadonlySet<string> = new Set(['escape', 'q']);

type ReadyProps = { messages: number; command: string };

const Ready = ({ messages, command }: ReadyProps) => {
  const hex = useHex();

  return (
    <>
      <text fg={hex.success}>{`Session ready · ${messages} messages.`}</text>
      <text fg={hex.secondary} wrapMode="word">
        {PI_FORK_WORDS.run}
      </text>
      <text fg={hex.text} bg={hex.inputBg} wrapMode="char" marginY={1}>
        {command}
      </text>
      <text fg={hex.muted} wrapMode="word">
        {PI_FORK_WORDS.separate}
      </text>
      <text fg={hex.warn} wrapMode="word">
        {PI_FORK_WORDS.checkout}
      </text>
    </>
  );
};

const actionLabel = ({ isPending, isError, isSuccess, data }: ReturnType<typeof usePiFork>) => {
  if (isPending) return 'Preparing...';

  if (isError) return 'Try again';

  if (data) return 'Copy command';

  return isSuccess ? 'Refresh conversation' : 'Create Pi session';
};

export const ForkPanel = ({ chat, name }: { chat: string; name: string }) => {
  const hex = useHex();
  const renderer = useRenderer();
  const { toast } = useToast();
  const open = useChat((state) => state.open);
  const fork = usePiFork(chat);
  const { data, error, isPending, isSuccess, mutate } = fork;

  const act = () => {
    if (isPending) return;

    if (!data) return mutate();

    copyText(renderer, data.command);
    toast('Copied. Run it in your terminal.');
  };

  usePaneKeys('overlay', (event) => {
    const key = keyName(event);

    if (key === 'return') act();
    else if (CLOSES.has(key)) open(undefined);

    return true;
  });

  return (
    <Popup title="Fork to Pi" about={name} width={WIDTH}>
      <text fg={hex.secondary} wrapMode="word" marginBottom={1}>
        {PI_FORK_WORDS.intro}
      </text>
      {data && <Ready {...data} />}
      {isSuccess && !data && (
        <text fg={hex.warn} wrapMode="word">
          {PI_FORK_WORDS.changed}
        </text>
      )}
      {error && (
        <text fg={hex.error} wrapMode="word">
          {`${icons.warning}  ${errorMessage(error)}`}
        </text>
      )}
      <text
        fg={isPending ? hex.muted : hex.primary}
        attributes={TextAttributes.BOLD}
        marginTop={1}
        onMouseUp={press(act)}
      >
        {actionLabel(fork)}
        <span fg={hex.blue}>{isPending ? '' : '  enter'}</span>
      </text>
    </Popup>
  );
};

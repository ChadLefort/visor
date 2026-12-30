import { TextAttributes } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useMutation } from '@tanstack/react-query';
import { useApp } from '@visor/cli-shared/app/context';
import { press } from '@visor/cli-shared/components/press';
import { toast } from '@visor/cli-shared/components/Toast';
import { errorMessage } from '@visor/cli-shared/error-message';
import { copyText } from '@visor/cli-shared/hooks/useSelectionClipboard';
import { keyName } from '@visor/cli-shared/navigation/key-name';
import { Popup } from '@visor/cli-shared/popup/Popup';
import { useHex } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { apiPath } from '@visor/shared/api/api-paths';
import { PI_FORK_WORDS, PiForkSchema } from '@visor/shared/chats/pi-handoff';
import type { PiFork } from '@visor/shared/chats/pi-handoff';

import { usePaneKeys } from '../keys/keys';
import { useChat } from '../screen/store';

const WIDTH = 78;

const CLOSES: ReadonlySet<string> = new Set(['escape', 'q']);

const Ready = ({ messageCount, command }: Pick<PiFork, 'messageCount' | 'command'>) => {
  const hex = useHex();

  return (
    <>
      <text fg={hex.success}>{`Session ready · ${messageCount} messages.`}</text>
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

const actionLabel = (isPending: boolean, isError: boolean, made: boolean) => {
  if (isPending) return 'Preparing...';

  if (isError) return 'Try again';

  return made ? 'Copy command' : 'Create Pi session';
};

export const ForkPanel = ({ chat, name }: { chat: string; name: string }) => {
  const hex = useHex();
  const renderer = useRenderer();
  const open = useChat((state) => state.open);
  const { chats } = useApp();

  const { data, error, isPending, isError, mutate } = useMutation({
    mutationFn: () => chats.post(apiPath('piFork', { key: chat }), {}, PiForkSchema),
  });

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
      {data && <Ready messageCount={data.messageCount} command={data.command} />}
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
        {actionLabel(isPending, isError, Boolean(data))}
        <span fg={hex.blue}>{isPending ? '' : '  enter'}</span>
      </text>
    </Popup>
  );
};

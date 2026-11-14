import { TextAttributes } from '@opentui/core';
import { useViewKeyboard } from '@visor/cli-shared/hooks/useViewKeyboard';
import { useHex } from '@visor/cli-shared/theme/colors';
import { useState } from 'react';

type ConfirmProps = {
  message: string;
  onConfirm: () => void;
  onCancel: () => void;
  defaultValue?: boolean;
};

type ConfirmAction = 'toggle' | 'confirm' | 'cancel' | 'submit' | null;

const confirmActions: Record<string, Exclude<ConfirmAction, null>> = {
  left: 'toggle',
  right: 'toggle',
  tab: 'toggle',
  h: 'toggle',
  l: 'toggle',
  y: 'confirm',
  Y: 'confirm',
  n: 'cancel',
  N: 'cancel',
  return: 'submit',
  escape: 'cancel',
};

const getConfirmAction = (key: string): ConfirmAction => confirmActions[key] ?? null;

const ConfirmChoice = ({
  selected,
  label,
  background,
}: {
  selected: boolean;
  label: string;
  background: string;
}) => {
  const hex = useHex();

  return (
    <text
      fg={selected ? hex.text : hex.muted}
      bg={selected ? background : undefined}
      attributes={TextAttributes.BOLD}
    >
      {` ${label} `}
    </text>
  );
};

export const Confirm = ({ message, onConfirm, onCancel, defaultValue = true }: ConfirmProps) => {
  const hex = useHex();

  const [selected, setSelected] = useState<boolean>(defaultValue);

  useViewKeyboard((event) => {
    if (event.eventType !== 'press') return;

    const action = getConfirmAction(event.name);

    if (action === 'toggle') {
      setSelected((value) => !value);

      return;
    }

    if (action === 'confirm') {
      onConfirm();

      return;
    }

    if (action === 'cancel') {
      onCancel();

      return;
    }

    if (action === 'submit') {
      selected ? onConfirm() : onCancel();
    }
  });

  return (
    <box flexDirection="column" gap={1}>
      <text fg={hex.text}>{message}</text>
      <box flexDirection="row" gap={1}>
        <ConfirmChoice selected={selected} label="Yes" background={hex.success} />
        <ConfirmChoice selected={!selected} label="No" background={hex.error} />
      </box>
    </box>
  );
};

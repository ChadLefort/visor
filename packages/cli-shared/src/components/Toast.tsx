import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect } from 'react';
import { create } from 'zustand';

type ToastType = 'success' | 'error' | 'info';

type ToastEntry = { message: string; type: ToastType };

const DURATIONS: Record<ToastType, number> = { success: 2500, info: 2500, error: 8000 };

const toastIcon: Record<ToastType, string> = {
  success: icons.success,
  error: icons.error,
  info: icons.bolt,
};

const toastColor: Record<ToastType, CliColor> = {
  success: 'success',
  error: 'error',
  info: 'blue',
};

const useToastStore = create<{ shown: readonly ToastEntry[] }>()(() => ({ shown: [] }));

export const toast = (message: string, type: ToastType = 'success') => {
  const latest = { message, type };

  useToastStore.setState(({ shown }) => ({
    shown: [...shown.filter((each) => each.type === 'error' && each.message !== message), latest],
  }));

  setTimeout(
    () =>
      useToastStore.setState(({ shown }) => ({ shown: shown.filter((each) => each !== latest) })),
    DURATIONS[type],
  );
};

export const useToast = () => ({ toast });

export const ToastDisplay = () => {
  const hex = useHex();

  const shown = useToastStore((state) => state.shown);

  useEffect(() => () => useToastStore.setState({ shown: [] }), []);

  if (!shown.length) return null;

  return (
    <box position="absolute" bottom={2} right={0} maxWidth="100%" alignItems="flex-end">
      {shown.map(({ message, type }) => (
        <box
          key={message}
          borderStyle="rounded"
          borderColor={hex[toastColor[type]]}
          backgroundColor={hex.focusBg}
          padding={1}
          minWidth={40}
          minHeight={2}
          justifyContent="center"
        >
          <text fg={hex[toastColor[type]]} attributes={TextAttributes.BOLD}>
            {toastIcon[type]} {message}
          </text>
        </box>
      ))}
    </box>
  );
};

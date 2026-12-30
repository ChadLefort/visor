import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect } from 'react';
import { create } from 'zustand';

type ToastType = 'success' | 'error' | 'info';

type ToastEntry = { message: string; type: ToastType };

const TOAST_DURATION = 2500;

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

const useToastStore = create<{ latest?: ToastEntry }>()(() => ({}));

export const toast = (message: string, type: ToastType = 'success') => {
  const latest = { message, type };

  useToastStore.setState({ latest });

  setTimeout(() => {
    if (useToastStore.getState().latest === latest) useToastStore.setState({ latest: undefined });
  }, TOAST_DURATION);
};

export const useToast = () => ({ toast });

export const ToastDisplay = () => {
  const hex = useHex();

  const latest = useToastStore((state) => state.latest);

  useEffect(() => () => useToastStore.setState({ latest: undefined }), []);

  if (!latest) {
    return null;
  }

  return (
    <box position="absolute" bottom={2} right={0} flexDirection="row" justifyContent="flex-end">
      <box
        borderStyle="rounded"
        borderColor={hex[toastColor[latest.type]]}
        backgroundColor={hex.focusBg}
        padding={1}
        minWidth={40}
        minHeight={2}
        justifyContent="center"
      >
        <text fg={hex[toastColor[latest.type]]} attributes={TextAttributes.BOLD}>
          {toastIcon[latest.type]} {latest.message}
        </text>
      </box>
    </box>
  );
};

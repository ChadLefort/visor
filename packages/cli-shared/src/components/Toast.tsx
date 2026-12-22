import { TextAttributes } from '@opentui/core';
import { useHex } from '@visor/cli-shared/theme/colors';
import type { CliColor } from '@visor/cli-shared/theme/colors';
import { icons } from '@visor/cli-shared/theme/icons';
import { useEffect } from 'react';
import { create } from 'zustand';

type ToastType = 'success' | 'error' | 'info';

type ToastEntry = {
  id: number;
  message: string;
  type: ToastType;
};

type ToastState = {
  nextId: number;
  toasts: ToastEntry[];
  toast: (message: string, type?: ToastType) => void;
  dismiss: (id: number) => void;
};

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

const useToastStore = create<ToastState>()((set, get) => ({
  nextId: 0,
  toasts: [],
  toast: (message, type = 'success') => {
    const id = get().nextId;

    set((state) => ({
      nextId: state.nextId + 1,
      toasts: [...state.toasts, { id, message, type }],
    }));

    setTimeout(() => {
      get().dismiss(id);
    }, TOAST_DURATION);
  },
  dismiss: (id) => {
    set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) }));
  },
}));

export const useToast = () => ({ toast: useToastStore((state) => state.toast) });

export const ToastDisplay = () => {
  const hex = useHex();

  const toasts = useToastStore((state) => state.toasts);

  useEffect(() => () => useToastStore.setState({ toasts: [] }), []);

  const latest = toasts.at(-1);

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

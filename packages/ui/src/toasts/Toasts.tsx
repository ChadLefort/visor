import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import type { FC } from 'react';
import {
  Button,
  Text,
  UNSTABLE_Toast as Toast,
  UNSTABLE_ToastContent as ToastContent,
  UNSTABLE_ToastRegion as ToastRegion,
} from 'react-aria-components';
import type { QueuedToast } from 'react-aria-components';
import { useStore } from 'zustand';

import { IconButton } from '../controls/controls';
import { LoadingRing } from '../feedback/LoadingRing';
import { isAssertive, toastQueue, toastViews } from './toast';
import type { ToastKind, ToastView } from './toast';

const ICONS: Partial<Record<ToastKind, LucideIcon>> = {
  success: CircleCheck,
  info: Info,
  warning: TriangleAlert,
  error: CircleAlert,
};

const ToastItem: FC<{ toast: QueuedToast<ToastView> }> = ({ toast }) => {
  const view = useStore(toastViews, (views) => views[toast.key]) ?? toast.content;
  const Icon = ICONS[view.kind];
  const { action, link } = view;

  return (
    <Toast
      toast={toast}
      className="toast"
      data-popup
      data-kind={view.kind}
      data-detail={view.detail || link ? '' : undefined}
      data-toast-key={toast.key}
    >
      <div className="toast-body">
        {view.kind === 'working' ? (
          <LoadingRing size={18} className="toast-icon" />
        ) : (
          Icon && <Icon size={18} className="toast-icon" aria-hidden="true" />
        )}
        <ToastContent className="toast-content" role={isAssertive(view.kind) ? 'alert' : 'status'}>
          <Text slot="title" elementType="div" className="toast-title">
            {view.title}
          </Text>
          {view.detail && (
            <Text slot="description" elementType="div" className="toast-detail">
              {view.detail}
            </Text>
          )}
          {link && (
            <a className="toast-link" href={link.href} target="_blank" rel="noopener noreferrer">
              {link.label}
            </a>
          )}
        </ToastContent>
      </div>
      {action && (
        <Button
          className="text-button toast-action"
          onPress={() => {
            toastQueue.close(toast.key);
            action.onPress();
          }}
        >
          {action.label}
        </Button>
      )}
      <IconButton label="Close" slot="close" className="toast-close">
        <X size={15} aria-hidden="true" />
      </IconButton>
    </Toast>
  );
};

const inRegion = (node: EventTarget | null) =>
  node instanceof Element && Boolean(node.closest('.toast-region'));

/**
 * Escape closes the focused toast, since React Aria's toast passes no key handlers on. F6 or Shift+F6
 * from the toasts goes back to where focus was before them: the region is the app's only React Aria
 * landmark, so the landmark keys run off its end, which React Aria lets us take.
 */
const useRegionKeys = () => {
  useEffect(() => {
    let before: HTMLElement | undefined;

    const remember = (event: FocusEvent) => {
      if (!inRegion(event.target) || inRegion(event.relatedTarget)) return;

      before = event.relatedTarget instanceof HTMLElement ? event.relatedTarget : undefined;
    };

    const goBack = (event: Event) => {
      const back = before?.isConnected ? before : document.getElementById('main-content');

      if (!inRegion(event.target) || !back) return;

      event.preventDefault();
      back.focus();
    };

    const keys = (event: KeyboardEvent) => {
      if (!inRegion(event.target)) return;

      // F6 stays in the page: React Aria or the step back above moves focus, never the browser,
      // which would take it to the address bar.
      if (event.key === 'F6') {
        event.preventDefault();

        return;
      }

      const key =
        event.key === 'Escape' && event.target instanceof Element
          ? event.target.closest<HTMLElement>('[data-toast-key]')?.dataset.toastKey
          : undefined;

      if (!key) return;

      event.stopPropagation();
      toastQueue.close(key);
    };

    document.addEventListener('focusin', remember);
    document.addEventListener('react-aria-landmark-navigation', goBack);
    document.addEventListener('keydown', keys);

    return () => {
      document.removeEventListener('focusin', remember);
      document.removeEventListener('react-aria-landmark-navigation', goBack);
      document.removeEventListener('keydown', keys);
    };
  }, []);
};

export const Toasts: FC = () => {
  useRegionKeys();

  return (
    <ToastRegion queue={toastQueue} className="toast-region" data-vim-pane="off">
      {({ toast }) => <ToastItem toast={toast} />}
    </ToastRegion>
  );
};

import type { Dashboard } from '@visor/shared/home/dashboard';
import type { NoticeTarget, TaskNotice } from '@visor/shared/notifications/notices';
import { Button } from '@visor/ui/controls/controls';
import { Bell, CheckCheck, CircleAlert } from 'lucide-react';
import { useRef } from 'react';
import type { FC } from 'react';
import {
  Dialog,
  DialogTrigger,
  Heading,
  Popover,
  SwitchButton,
  SwitchField,
} from 'react-aria-components';

import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

import { useClearNotices, useNotifications } from './useNotifications';
import './assets/notifications.css';

type NotificationsProps = {
  dashboard?: Dashboard;
  onOpen: (target: NoticeTarget) => void;
};

type NotificationListProps = {
  notices: TaskNotice[];
  onOpen: (target: NoticeTarget) => void;
  close: () => void;
};

const NotificationList: FC<NotificationListProps> = ({ notices, onOpen, close }) => (
  <ul className="notification-list">
    {notices.map((notice) => (
      <li key={notice.id}>
        <Button
          className="notification-item"
          data-status={notice.status}
          onPress={() => {
            onOpen(notice.target);
            close();
          }}
        >
          {notice.status === 'completed' ? (
            <CheckCheck size={18} aria-hidden="true" />
          ) : (
            <CircleAlert size={18} aria-hidden="true" />
          )}
          <span>
            <strong>{notice.title}</strong>
            <span>{notice.detail}</span>
          </span>
        </Button>
      </li>
    ))}
  </ul>
);

type NotificationsFooterProps = {
  enabled: boolean;
  error: string;
  toggle: () => Promise<void>;
};

const NotificationsFooter: FC<NotificationsFooterProps> = ({ enabled, error, toggle }) => (
  <div className="notifications-footer">
    <SwitchField
      isSelected={enabled}
      onChange={() => {
        void toggle();
      }}
    >
      <SwitchButton className="switch" data-setting-field>
        <span className="notifications-switch-label" data-setting-label>
          <strong>System alerts</strong>
          <span>Show alerts while Visor is in the background.</span>
        </span>
        <span className="switch-track" aria-hidden="true" />
      </SwitchButton>
    </SwitchField>
    {error && (
      <p className="notifications-error" role="alert">
        {error}
      </p>
    )}
  </div>
);

type NotificationContentProps = NotificationListProps &
  NotificationsFooterProps & {
    clear: ReturnType<typeof useClearNotices>;
  };

const NotificationContent: FC<NotificationContentProps> = ({
  notices,
  onOpen,
  close,
  clear,
  enabled,
  error,
  toggle,
}) => (
  <>
    <header className="notifications-header">
      <Heading slot="title" className="notifications-title">
        Notifications
      </Heading>
      {notices.length > 0 && (
        <Button
          className="button button-quiet notifications-clear"
          isDisabled={clear.isPending}
          onPress={() =>
            mutateWithRetry(
              clear.mutate,
              notices.map((notice) => notice.id),
              "Couldn't clear the notifications",
            )
          }
        >
          Clear all
        </Button>
      )}
    </header>
    {notices.length ? (
      <NotificationList notices={notices} onOpen={onOpen} close={close} />
    ) : (
      <p className="notifications-empty">No task updates right now.</p>
    )}
    <NotificationsFooter enabled={enabled} error={error} toggle={toggle} />
  </>
);

export const Notifications: FC<NotificationsProps> = ({ dashboard, onOpen }) => {
  const { notices, enabled, error, toggle } = useNotifications(dashboard);
  const clear = useClearNotices();
  // Anchoring to the whole action group lines the popover up with the page's right edge.
  const anchor = useRef<Element | null>(null);

  return (
    <DialogTrigger>
      <Button
        className="icon-button notifications-trigger"
        ref={(button) => {
          anchor.current = button?.closest('[data-topbar-actions]') ?? button;
        }}
        aria-label={`Notifications${notices.length ? `, ${notices.length} updates` : ''}`}
      >
        <Bell size={18} />
        {notices.length > 0 && (
          <span className="notification-count" aria-hidden="true">
            {notices.length}
          </span>
        )}
      </Button>
      <Popover
        className="notifications-popover"
        placement="bottom end"
        triggerRef={anchor}
        offset={16}
      >
        <Dialog className="notifications-dialog">
          {({ close }) => (
            <NotificationContent
              notices={notices}
              onOpen={onOpen}
              close={close}
              clear={clear}
              enabled={enabled}
              error={error}
              toggle={toggle}
            />
          )}
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
};

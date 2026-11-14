import type { MacPermission, PermissionCheck } from '@visor/shared/setup';
import { Button, IconButton } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { CircleCheck, CircleHelp, FolderOpen, Settings } from 'lucide-react';
import type { FC } from 'react';

import { useNotificationPreference } from '@/web/notifications/useNotifications';

import { useMacPermissionAction } from './permissions';

const privacy = (pane: string) =>
  `In System Settings, under Privacy & Security, ${pane}, turn on Visor.`;

const NOT_LISTED = 'If it isn’t listed, press + and choose Visor.';

const LABELS = {
  notifications: {
    name: 'Notifications',
    purpose: 'Alerts when work needs your attention.',
    guide: undefined,
  },
  'app-management': {
    name: 'App Management',
    purpose: 'Let agents update other apps.',
    guide: `${privacy('App Management')} ${NOT_LISTED}`,
  },
  'local-network': {
    name: 'Local Network',
    purpose: 'Connect to linked instances and nearby devices.',
    guide: `Allow it when macOS asks. If it doesn’t ask: ${privacy('Local Network')}`,
  },
  'full-disk': {
    name: 'Full Disk Access',
    purpose: 'Optional access to protected files.',
    guide: `${privacy('Full Disk Access')} ${NOT_LISTED}`,
  },
  accessibility: {
    name: 'Accessibility',
    purpose: 'Let the bot see and use other apps.',
    guide: `${privacy('Accessibility')} ${NOT_LISTED}`,
  },
};

// Turned on only in System Settings: Visor can open the pane, but there's nothing to request.
const MANUAL = new Set<MacPermission>(['app-management', 'full-disk', 'accessibility']);

const statusOf = ({ permission, granted }: PermissionCheck) => {
  if (granted === undefined) return 'Can’t confirm';

  if (permission === 'notifications') return granted ? 'Approved' : 'Not allowed';

  return granted ? 'Confirmed' : 'Off';
};

type PermissionRowProps = { check: PermissionCheck; onRecheck: () => void };

const usePermissionSetup = ({ check, onRecheck }: PermissionRowProps) => {
  const action = useMacPermissionAction();
  const notifications = useNotificationPreference();
  const busy = action.isPending || notifications.pending;
  const notification = check.permission === 'notifications';
  const enable = notification && (!check.granted || !notifications.enabled);

  const request = async () => {
    if (notification) {
      await notifications.enable();
      onRecheck();

      return;
    }

    action.mutate({ action: 'network' }, { onSettled: onRecheck });
  };

  return { action, notifications, busy, enable, request };
};

const PermissionActions: FC<PermissionRowProps> = (props) => {
  const { permission, granted } = props.check;
  const setup = usePermissionSetup(props);
  const { action, busy, enable, request } = setup;
  const network = permission === 'local-network';
  const requestable = enable || (network && granted !== true);
  const notificationLabel = granted ? 'Enable notifications' : 'Allow notifications';
  const manual = MANUAL.has(permission);
  const settingsLabel = `Open ${LABELS[permission].name} Settings`;
  const openSettings = () => action.mutate({ action: 'open', permission });

  return (
    <>
      <div className="mac-permission-actions">
        {requestable ? (
          <>
            <Button
              className="button button-primary"
              isDisabled={busy}
              onPress={() => void request()}
            >
              {network ? 'Request access' : notificationLabel}
            </Button>
            <IconButton label={settingsLabel} isDisabled={busy} onPress={openSettings}>
              <Settings size={16} aria-hidden="true" />
            </IconButton>
          </>
        ) : (
          <Button
            className="button"
            isDisabled={busy}
            aria-label={settingsLabel}
            onPress={openSettings}
          >
            <Settings size={16} aria-hidden="true" />
            Open settings
          </Button>
        )}
        {manual && !granted && (
          <IconButton
            label="Show Visor in Finder"
            isDisabled={busy}
            onPress={() => action.mutate({ action: 'reveal' })}
          >
            <FolderOpen size={16} aria-hidden="true" />
          </IconButton>
        )}
      </div>
      <PermissionFeedback check={props.check} setup={setup} />
    </>
  );
};

type PermissionFeedbackProps = {
  check: PermissionCheck;
  setup: ReturnType<typeof usePermissionSetup>;
};

const PermissionFeedback: FC<PermissionFeedbackProps> = ({ check, setup }) => {
  const { action, notifications } = setup;

  return (
    <div className="mac-permission-feedback">
      {action.isSuccess && action.variables?.action === 'network' && !check.granted && (
        <span className="setup-muted" role="status">
          Asked macOS. If nothing appeared, turn it on in System Settings.
        </span>
      )}
      {check.permission === 'notifications' && !check.granted && notifications.error && (
        <ErrorNotice>{notifications.error}</ErrorNotice>
      )}
    </div>
  );
};

export const PermissionRow: FC<PermissionRowProps> = ({ check, onRecheck }) => {
  const verified = check.granted === true;
  const Icon = verified ? CircleCheck : CircleHelp;
  const label = LABELS[check.permission];

  return (
    <li className="mac-permission-row" data-verified={verified}>
      <Icon size={20} aria-hidden="true" />
      <div className="mac-permission-text">
        <div className="mac-permission-title">
          <strong>{label.name}</strong>
          <span className="mac-permission-status" role="status">
            {statusOf(check)}
          </span>
        </div>
        <span className="setup-muted">{label.purpose}</span>
        {!verified && label.guide && (
          <span className="setup-muted mac-permission-guide">{label.guide}</span>
        )}
      </div>
      <PermissionActions check={check} onRecheck={onRecheck} />
    </li>
  );
};

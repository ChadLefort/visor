import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC } from 'react';

import { PermissionRow } from './PermissionRow';
import { useMacPermissionChecks, useMacPermissions } from './permissions';

import './assets/permissions.css';

type PermissionsSectionProps = { settings?: boolean };

export const PermissionsSection: FC<PermissionsSectionProps> = ({ settings = false }) => {
  const available = useMacPermissions();
  const permissions = useMacPermissionChecks();

  if (!available) return null;

  return (
    <section
      className={`${settings ? 'settings-section' : 'setup-section'} mac-permissions`}
      aria-labelledby="mac-permissions-title"
      data-setting-id="permissions.mac"
    >
      <div className="mac-permissions-heading">
        <h2 id="mac-permissions-title">macOS permissions</h2>
        <Button
          className="button button-quiet"
          isDisabled={permissions.isFetching}
          onPress={() => void permissions.refetch()}
        >
          {permissions.isFetching ? 'Checking…' : 'Check again'}
        </Button>
      </div>
      <p className="setup-muted">
        macOS doesn’t let apps read these switches, so Visor shows a check only when it can confirm
        access itself. No check doesn’t always mean a switch is off.
      </p>
      {permissions.error && <ErrorNotice>{errorText(permissions.error)}</ErrorNotice>}
      {permissions.isPending && <p role="status">Checking macOS permissions…</p>}
      <ul className="mac-permissions-list">
        {permissions.data?.map((check) => (
          <PermissionRow
            key={check.permission}
            check={permissions.isError ? { permission: check.permission } : check}
            onRecheck={() => void permissions.refetch()}
          />
        ))}
      </ul>
      <p className="setup-muted">
        Already on but not confirmed? macOS can lose track of Visor after an update. Remove Visor
        from the list with −, then add it back.
      </p>
      <p className="setup-muted">
        If macOS asks to restart Visor, finish active work, then restart its backend in Settings →
        Instances. Quitting Visor or closing its window leaves the backend running. If macOS asks to
        restart this Mac, do that instead.
      </p>
    </section>
  );
};

import '@/web/shared/assets/setup-controls.css';

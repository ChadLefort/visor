import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Bone, range, skeleton } from '@visor/ui/Skeleton';
import { toast } from '@visor/ui/toast';
import { type FC, useId, useState } from 'react';

import { useRememberCounts, useRememberedCount } from '@/web/settings/remembered-counts';

import { ConnectionCode } from './ConnectionCode';
import { useCreateExtensionCode, useExtensionPairings, useRevokeExtension } from './hooks';

type ExtensionProps = {
  pairing: NonNullable<ReturnType<typeof useExtensionPairings>['data']>['pairings'][number];
};

const ConnectedExtension: FC<ExtensionProps> = ({ pairing }) => {
  const [confirming, setConfirming] = useState(false);
  const revoke = useRevokeExtension();
  const connected = displayTime(new Date(pairing.createdAt).toISOString());

  return (
    <li className="settings-link">
      <div className="settings-link-row">
        <span className="settings-link-name settings-link-fill">
          <strong>Connected {connected}</strong>
          <span className="settings-link-id" title={pairing.extensionId}>
            {pairing.extensionId}
          </span>
        </span>
        <Button
          className="button button-quiet settings-link-remove"
          aria-label={`Revoke the extension connected ${connected}`}
          onPress={() => {
            revoke.reset();
            setConfirming(true);
          }}
          isDisabled={revoke.isPending}
        >
          Revoke
        </Button>
      </div>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title="Revoke extension access?"
        confirmLabel="Revoke access"
        pendingLabel="Revoking…"
        pending={revoke.isPending}
        error={revoke.error}
        onConfirm={() => revoke.mutate(pairing.id, { onSuccess: () => setConfirming(false) })}
      >
        <p>
          Disconnect this extension? Your drafts will stay. Reconnecting needs a new connection
          code.
        </p>
      </ConfirmDialog>
    </li>
  );
};

// The extensions while they load, as many as last time: none, usually, which is a line saying so.
const ExtensionBones: FC = () => {
  const count = useRememberedCount('extensions', 0);

  if (!count)
    return (
      <p {...skeleton('Loading connected extensions')}>
        <Bone width="30%" />
      </p>
    );

  return (
    <ul className="settings-links" {...skeleton('Loading connected extensions')}>
      {range(count).map((index) => (
        <li key={index} className="settings-link">
          <div className="settings-link-row">
            <span className="settings-link-name settings-link-fill">
              <strong>
                <Bone width="40%" />
              </strong>
              <span className="settings-link-id">
                <Bone width="60%" />
              </span>
            </span>
            <Bone width={78} height="var(--control-height)" className="bone-box" />
          </div>
        </li>
      ))}
    </ul>
  );
};

const ConnectedExtensions: FC = () => {
  const title = useId();
  const extensions = useExtensionPairings();
  const connected = extensions.data?.pairings.filter((pairing) => pairing.revokedAt === null);

  useRememberCounts(connected && { extensions: connected.length });

  return (
    <section
      className="settings-subsection"
      data-setting-id="extension.clients"
      aria-labelledby={title}
    >
      <h3 id={title}>Connected extensions</h3>
      {extensions.isPending && <ExtensionBones />}
      {extensions.error && (
        <ErrorNotice retry={() => void extensions.refetch()}>
          {errorText(extensions.error)}
        </ErrorNotice>
      )}
      {connected?.length === 0 && <p>No extensions connected.</p>}
      {Boolean(connected?.length) && (
        <ul className="settings-links">
          {connected?.map((pairing) => (
            <ConnectedExtension key={pairing.id} pairing={pairing} />
          ))}
        </ul>
      )}
    </section>
  );
};

export const BrowserExtensionSettings: FC = () => {
  const connection = useCreateExtensionCode();

  return (
    <fieldset className="settings-section browser-extension-settings">
      <legend>Browser extension</legend>
      <p className="settings-section-description">
        Add Chrome captures to your drafts. Keep the destination instance open in Visor.
      </p>
      <div className="settings-actions">
        <Button
          className="button button-primary"
          data-setting-id="extension.pair"
          isDisabled={connection.isPending}
          onPress={() =>
            connection.mutate(undefined, {
              onError: (error) => toast.error("Couldn't make a connection code", { error }),
            })
          }
        >
          {connection.isPending ? 'Generating code…' : 'Generate connection code'}
        </Button>
      </div>
      {connection.data && <ConnectionCode key={connection.data.code} {...connection.data} />}
      <ConnectedExtensions />
    </fieldset>
  );
};

import type { FrameDevice, FrameSettingsView } from '@visor/shared/frame/frame';
import { frameUpdateRefusal } from '@visor/shared/frame/frame-update';
import type { FrameApp, FrameUpdateStatus } from '@visor/shared/frame/frame-update';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls/controls';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { Check, Smartphone, Upload } from 'lucide-react';
import { useId, useState } from 'react';
import type { FC } from 'react';
import { CheckboxButton, CheckboxField, FileTrigger } from 'react-aria-components';

import { FRAME_APP_INTRO, heldText, shortFingerprint } from './frame-app-text';
import { useSendFrameUpdate, useUploadFrameApp } from './frame-hooks';

const runsText = ({ app, build, signer }: FrameDevice) =>
  build === undefined
    ? `Runs ${app ? `app ${app}` : 'an app'} that doesn’t say its build`
    : `Runs ${app ?? 'app'} · build ${build}${signer ? ` · signed ${shortFingerprint(signer)}` : ''}`;

const progressText = ({ state, versionName, reason, at }: FrameUpdateStatus) => {
  switch (state) {
    case 'sent':
      return `Sent ${versionName}. Waiting for the frame to fetch it.`;
    case 'downloading':
      return `Downloading ${versionName}…`;
    case 'downloaded':
      return `Downloaded ${versionName} and checked it.`;
    case 'waiting':
      return 'Waiting for a tap on Install on the frame.';
    case 'installing':
      return `Installing ${versionName}…`;
    case 'blocked':
      return 'Unknown sources is off on the frame. Turn it on where the frame shows, then send it again.';
    case 'failed':
      return `Couldn’t install ${versionName}: ${reason ?? 'the frame didn’t say why'}.`;
    case 'installed':
      return `Updated to ${versionName} ${displayTime(at)}.`;
  }
};

const FrameUpdateRow: FC<{ device: FrameDevice; app: FrameApp | undefined }> = ({
  device,
  app,
}) => {
  const send = useSendFrameUpdate();
  const [reinstall, setReinstall] = useState(false);
  const statusId = useId();
  const same = app !== undefined && device.build === app.versionCode;
  const refusal = frameUpdateRefusal(device, app, same && reinstall);
  const update = device.update?.versionCode === app?.versionCode ? device.update : undefined;

  const status =
    (update && progressText(update)) ??
    refusal ??
    `Ready to update to ${app?.versionName ?? 'the new version'}.`;

  return (
    <li className="sp-where">
      <div className="sp-where-text">
        <div className="sp-where-name">{device.name}</div>
        <div className="sp-where-meta">{runsText(device)}</div>
        <div className="sp-where-meta" id={statusId} role="status">
          {status}
        </div>
        {same && (
          <CheckboxField isSelected={reinstall} onChange={setReinstall}>
            <CheckboxButton className="settings-checkbox">
              <span className="settings-check-indicator" aria-hidden="true">
                <Check size={14} />
              </span>
              Reinstall this version
            </CheckboxButton>
          </CheckboxField>
        )}
        {send.error && <ErrorNotice>{errorText(send.error)}</ErrorNotice>}
      </div>
      <Button
        className="button"
        aria-describedby={statusId}
        isDisabled={Boolean(refusal) || send.isPending}
        onPress={() => send.mutate({ id: device.id, reinstall: same && reinstall })}
      >
        {send.isPending ? 'Sending…' : `Update ${device.name}`}
      </Button>
    </li>
  );
};

export const FrameAppCard: FC<{ view: FrameSettingsView }> = ({ view }) => {
  const title = useId();
  const upload = useUploadFrameApp();

  return (
    <section className="sp-card sp-app" aria-labelledby={title} data-setting-id="frame.app">
      <h2 className="sp-h2" id={title}>
        <Smartphone size={20} aria-hidden="true" />
        Frame app
      </h2>
      <p className="sp-text">{FRAME_APP_INTRO}</p>
      <div className="sp-row sp-wrap">
        <FileTrigger
          acceptedFileTypes={['.apk', 'application/vnd.android.package-archive']}
          onSelect={(files) => {
            const file = files?.[0];

            if (file) upload.mutate(file);
          }}
        >
          <Button className="button" isDisabled={upload.isPending}>
            <Upload size={16} aria-hidden="true" />
            {view.app ? 'Replace the APK' : 'Add the APK'}
          </Button>
        </FileTrigger>
        <span className="sp-mono" role="status">
          {upload.isPending ? 'Reading the APK…' : heldText(view.app)}
        </span>
      </div>
      {upload.error && <ErrorNotice>{errorText(upload.error)}</ErrorNotice>}
      {view.devices.length > 0 && (
        <ul className="sp-app-frames">
          {view.devices.map((device) => (
            <FrameUpdateRow key={device.id} device={device} app={view.app} />
          ))}
        </ul>
      )}
    </section>
  );
};

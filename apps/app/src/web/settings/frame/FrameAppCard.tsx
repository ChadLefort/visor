import type { FrameDevice, FrameSettingsView } from '@visor/shared/frame';
import {
  type FrameApp,
  frameUpdateRefusal,
  type FrameUpdateStatus,
} from '@visor/shared/frame-update';
import { errorText } from '@visor/ui/api';
import { Button } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { Check, Smartphone, Upload } from 'lucide-react';
import { type FC, useId, useState } from 'react';
import { Checkbox, FileTrigger } from 'react-aria-components';

import { FRAME_APP_INTRO, heldText, shortFingerprint } from './frame-app-text';
import { useSendFrameUpdate, useUploadFrameApp } from './frame-hooks';

// What the frame said of its app on its stream.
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
      return 'Unknown sources is off on the frame. The frame shows where to turn it on, then send it again.';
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
          <Checkbox className="settings-checkbox" isSelected={reinstall} onChange={setReinstall}>
            <span className="settings-check-indicator" aria-hidden="true">
              <Check size={14} />
            </span>
            Reinstall this version
          </Checkbox>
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

/**
 * The frame's Android app: the APK Visor holds, and for each paired frame the build it runs and a
 * button that sends it the held one. The button is off whenever Android would refuse the APK on
 * the frame, and says why.
 */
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

import { shortFingerprint } from '@visor/shared/sharing/certificates';
import { displayClock } from '@visor/shared/time/display-time';
import { errorText } from '@visor/ui/api';
import { Segmented } from '@visor/ui/controls/Segmented';
import { ModalDialog } from '@visor/ui/dialogs/ModalDialog';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useState } from 'react';
import type { FC } from 'react';
import { Button, Heading } from 'react-aria-components';

import { useAddPhone } from './sharing-hooks';

const HINTS = {
  ios: "Open it in Safari: other browsers can't install profiles.",
  android: 'Open it in Chrome.',
} as const;

const PHONES = [
  { id: 'ios', label: 'iPhone or iPad' },
  { id: 'android', label: 'Android or other' },
] as const;

type AddPhoneDialogProps = { onClose: () => void };

export const AddPhoneDialog: FC<AddPhoneDialogProps> = ({ onClose }) => {
  const phone = useAddPhone();
  const [kind, setKind] = useState<keyof typeof HINTS>('ios');

  return (
    <ModalDialog
      overlayClassName="confirm-overlay dialog-overlay"
      modalClassName="confirm-modal dialog-modal"
      onClose={onClose}
      className="settings-phone"
    >
      <Heading slot="title">Add a phone</Heading>
      <Segmented aria-label="Phone" options={PHONES} value={kind} onChange={setKind} />
      {phone.error && <ErrorNotice>{errorText(phone.error)}</ErrorNotice>}
      {phone.data ? (
        <figure className="settings-phone-code">
          <img
            src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(phone.data.svg)}`}
            alt={`QR code for ${phone.data.url}`}
            width={200}
            height={200}
          />
          <figcaption>{phone.data.url}</figcaption>
          <figcaption>
            Certificate {shortFingerprint(phone.data.fingerprint)}. The phone should show the same
            when it asks to trust Visor.
          </figcaption>
        </figure>
      ) : (
        !phone.error && <p>Making a code…</p>
      )}
      <ul className="settings-phone-hints">
        <li>Scan with your phone's camera.</li>
        <li>{HINTS[kind]}</li>
        <li>
          {phone.data ? `Works once. Expires ${displayClock(phone.data.until)}.` : 'Works once.'}
        </li>
      </ul>
      <div className="confirm-actions">
        <Button className="button button-primary" autoFocus onPress={onClose}>
          Done
        </Button>
      </div>
    </ModalDialog>
  );
};

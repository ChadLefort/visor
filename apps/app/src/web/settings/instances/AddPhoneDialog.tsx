import { shortFingerprint } from '@visor/shared/sharing/certificates';
import { errorText } from '@visor/ui/api';
import { Button, Segment } from '@visor/ui/controls/controls';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { useState } from 'react';
import type { FC } from 'react';
import { Heading, Label, RadioGroup } from 'react-aria-components';

import { InstancesDialog } from './InstancesDialog';
import { useAddPhone } from './sharing-hooks';

const HINTS = {
  ios: "Open it in Safari: other browsers can't install profiles.",
  android: 'Open it in Chrome.',
} as const;

type AddPhoneDialogProps = { onClose: () => void };

export const AddPhoneDialog: FC<AddPhoneDialogProps> = ({ onClose }) => {
  const phone = useAddPhone();
  const [kind, setKind] = useState<keyof typeof HINTS>('ios');

  return (
    <InstancesDialog onClose={onClose} className="settings-phone">
      <Heading slot="title">Add a phone</Heading>
      <RadioGroup
        value={kind}
        onChange={(value) => setKind(value === 'android' ? 'android' : 'ios')}
        orientation="horizontal"
      >
        <Label className="sr-only">Phone</Label>
        <div className="segmented">
          <Segment value="ios">iPhone or iPad</Segment>
          <Segment value="android">Android or other</Segment>
        </div>
      </RadioGroup>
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
          {phone.data
            ? `Works once, for ${Math.round((phone.data.until - phone.dataUpdatedAt) / 60_000)} minutes.`
            : 'Works once.'}
        </li>
      </ul>
      <div className="confirm-actions">
        <Button className="button button-primary" autoFocus onPress={onClose}>
          Done
        </Button>
      </div>
    </InstancesDialog>
  );
};

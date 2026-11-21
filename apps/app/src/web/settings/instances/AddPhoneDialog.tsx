import { errorText } from '@visor/ui/api';
import { Button, Modal, Segment } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { type FC, useState } from 'react';
import { Dialog, Heading, Label, ModalOverlay, RadioGroup } from 'react-aria-components';

import { useAddPhone } from './sharing-hooks';

const HINTS = {
  ios: "Open it in Safari: other browsers can't install profiles.",
  android: 'Open it in Chrome.',
} as const;

type AddPhoneDialogProps = { onClose: () => void };

/**
 * A QR code for a phone to set itself up with: the page it opens hands out Visor's certificate and,
 * on an iPhone, a profile that adds Visor to the home screen. The choice only changes the hint.
 */
export const AddPhoneDialog: FC<AddPhoneDialogProps> = ({ onClose }) => {
  const phone = useAddPhone();
  const [kind, setKind] = useState<keyof typeof HINTS>('ios');

  return (
    <ModalOverlay
      className="confirm-overlay dialog-overlay"
      isOpen
      isDismissable
      onOpenChange={(open) => !open && onClose()}
    >
      <Modal className="confirm-modal dialog-modal">
        <Dialog className="settings-phone">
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
            </figure>
          ) : (
            !phone.error && <p>Making a code…</p>
          )}
          <ul className="settings-phone-hints">
            <li>Scan with your phone's camera.</li>
            <li>{HINTS[kind]}</li>
            <li>
              {phone.data
                ? `Works once, until ${displayTime(new Date(phone.data.until).toISOString())}.`
                : 'Works once.'}
            </li>
          </ul>
          <div className="confirm-actions">
            <Button className="button button-primary" autoFocus onPress={onClose}>
              Done
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

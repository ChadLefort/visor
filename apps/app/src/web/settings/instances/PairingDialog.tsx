import type { PairingSide } from '@visor/shared/link';
import { hostnameOf } from '@visor/shared/network-names';
import { errorText } from '@visor/ui/api';
import { Button, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { InstanceBadge } from '@visor/ui/InstanceBadge';
import { type FC, type ReactNode, useState } from 'react';
import { Heading, Label, Text, TextField } from 'react-aria-components';

import { InstancesDialog } from './InstancesDialog';
import { useCancelPairing, useConfirmPairing, useEnterPairingCode } from './pairing-hooks';

const spaced = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const CODE = /^\d{6}$/;

type PairingDialogProps = {
  side?: PairingSide;
  /** Whether this instance asked to link, and so shows the code, or was asked, and takes it. */
  asked: boolean;
  /** How many other Visors are asking this one too; the code typed picks the one it's read from. */
  others?: number;
  pending?: ReactNode;
  onClose: () => void;
};

const message = (side: PairingSide, asked: boolean) => {
  if (side.state === 'linked')
    return {
      title: `${side.name} is linked`,
      body: asked
        ? 'It shares your profile and preferences now. Notifications still come to this instance, which leads.'
        : 'This instance shares your profile and preferences with the group now.',
    };

  if (side.state === 'waiting')
    return asked
      ? { title: `Link ${side.name}?`, body: `Waiting for ${side.name} to join…` }
      : {
          title: `Link with ${side.name}?`,
          body: `The code matches. Press Link on ${side.name} to finish.`,
        };

  return asked
    ? {
        title: `Link ${side.name}?`,
        body: `Once ${side.name} says the code matches, press Link here. Linked Visors share your profile and preferences, and this instance keeps leading.`,
      }
    : {
        title: `Link with ${side.name}?`,
        body: `This instance joins ${side.name}'s group and shares your profile and preferences with it. Notifications go to the instance that leads.`,
      };
};

const ShownCode: FC<{ side: PairingSide }> = ({ side }) =>
  side.code && side.state !== 'linked' ? (
    <>
      <p>Type this code on {side.name}, in Settings, Instances:</p>
      <p className="settings-pairing-code" aria-label={`Code ${side.code.split('').join(' ')}`}>
        {spaced(side.code)}
      </p>
    </>
  ) : null;

type TypedCodeProps = {
  side: PairingSide;
  others: number;
  code: string;
  onChange: (code: string) => void;
};

const TypedCode: FC<TypedCodeProps> = ({ side, others, code, onChange }) => (
  <>
    <p>
      {side.name} at {hostnameOf(side.url)} wants to link.
      {others > 0 &&
        ` So ${others === 1 ? 'does one other Visor' : `do ${others} other Visors`}; the code picks the one you read it from.`}
    </p>
    <TextField
      className="field field-mono"
      value={code}
      onChange={(next) => onChange(next.replaceAll(/\D/g, '').slice(0, 6))}
      inputMode="numeric"
      autoComplete="off"
      autoFocus
    >
      <Label>Code</Label>
      <Input placeholder="000000" />
      <Text slot="description">
        The six digits {side.name} shows. Only link a Visor that is yours.
      </Text>
    </TextField>
  </>
);

type ActionsProps = { done: boolean; onClose: () => void; onLink?: () => void };

const Actions: FC<ActionsProps> = ({ done, onClose, onLink }) => (
  <div className="confirm-actions">
    {done ? (
      <Button className="button button-primary" autoFocus onPress={onClose}>
        Done
      </Button>
    ) : (
      <>
        <Button className="button button-quiet" onPress={onClose}>
          Cancel
        </Button>
        <Button className="button button-primary" isDisabled={!onLink} onPress={onLink}>
          Link
        </Button>
      </>
    )}
  </div>
);

type LinkingProps = { side: PairingSide; asked: boolean; others: number; onClose: () => void };

// The side that asked links by its request; the side asked links by the code its owner types.
const Linking: FC<LinkingProps> = ({ side, asked, others, onClose }) => {
  const [code, setCode] = useState('');
  const confirm = useConfirmPairing();
  const enter = useEnterPairingCode();
  const waiting = side.state === 'confirm';
  const failure = asked ? confirm.error : enter.error;
  const ready = waiting && !confirm.isPending && !enter.isPending && (asked || CODE.test(code));
  const link = () => (asked ? confirm.mutate(side.id) : enter.mutate(code));

  return (
    <>
      {asked && <ShownCode side={side} />}
      {!asked && waiting && (
        <TypedCode side={side} others={others} code={code} onChange={setCode} />
      )}
      <p>{message(side, asked).body}</p>
      {side.error && <ErrorNotice>{side.error}</ErrorNotice>}
      {failure && <ErrorNotice>{errorText(failure)}</ErrorNotice>}
      <Actions
        done={side.state === 'linked' || side.state === 'failed'}
        onClose={onClose}
        onLink={ready ? link : undefined}
      />
    </>
  );
};

export const PairingDialog: FC<PairingDialogProps> = ({
  side,
  asked,
  others = 0,
  pending,
  onClose,
}) => {
  const cancel = useCancelPairing();
  const title = side ? message(side, asked).title : 'Link a Visor';

  const close = () => {
    if (side) cancel.mutate(side.id);

    onClose();
  };

  return (
    <InstancesDialog onClose={close} className="settings-pairing" aria-label={title}>
      {side && (
        <div className="settings-pairing-badge">
          <InstanceBadge {...side} />
        </div>
      )}
      <Heading slot="title">{title}</Heading>
      {side ? (
        <Linking side={side} asked={asked} others={others} onClose={close} />
      ) : (
        <>
          {pending}
          <Actions done={false} onClose={close} />
        </>
      )}
    </InstancesDialog>
  );
};

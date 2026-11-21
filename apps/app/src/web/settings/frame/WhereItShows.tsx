import { Link as RouterLink } from '@tanstack/react-router';
import {
  FRAME_LIMITS,
  FRAME_PAGE_PATH,
  type FrameDevice,
  type FrameLayout,
  type FrameSettingsView,
  type FrameSetupCreated,
} from '@visor/shared/frame';
import { errorText } from '@visor/ui/api';
import { ConfirmDialog } from '@visor/ui/ConfirmDialog';
import { Button, Input, Modal } from '@visor/ui/controls';
import { displayTime } from '@visor/ui/display-time';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useCopy } from '@visor/ui/useCopy';
import { ChevronRight, Copy, Ellipsis, Globe, Mic, Monitor, Pencil } from 'lucide-react';
import { type FC, Fragment, useEffect, useState } from 'react';
import {
  Dialog,
  Heading,
  Menu,
  MenuItem,
  MenuTrigger,
  ModalOverlay,
  Popover,
  TextField,
} from 'react-aria-components';

import { CopyCode } from '@/web/shared/CopyCode';

import { shortFingerprint } from './frame-app-text';
import { useCreateFrameSetup, useRenameFrame, useRevokeFrame } from './frame-hooks';
import { shortDay, showingText } from './layout-editor';

// The frame's name, which the owner renames in place: Enter keeps the new name, Escape the old.
const FrameName: FC<{ device: FrameDevice }> = ({ device }) => {
  const rename = useRenameFrame();
  const [name, setName] = useState<string>();

  const save = () => {
    const next = name?.trim();

    if (!next || next === device.name) return setName(undefined);

    rename.mutate({ id: device.id, name: next }, { onSuccess: () => setName(undefined) });
  };

  if (name === undefined)
    return (
      <span className="sp-where-name">
        {device.name}
        <Button
          className="icon-button"
          aria-label={`Rename ${device.name}`}
          onPress={() => {
            rename.reset();
            setName(device.name);
          }}
        >
          <Pencil size={14} aria-hidden="true" />
        </Button>
      </span>
    );

  return (
    <span className="sp-where-name">
      <TextField
        aria-label="Frame name"
        value={name}
        onChange={setName}
        maxLength={FRAME_LIMITS.deviceName}
        isReadOnly={rename.isPending}
        autoFocus
      >
        <Input
          className="sp-field"
          spellCheck={false}
          autoComplete="off"
          onFocus={(event) => event.currentTarget.select()}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setName(undefined);
            }
          }}
        />
      </TextField>
      {rename.error && <ErrorNotice>{errorText(rename.error)}</ErrorNotice>}
    </span>
  );
};

// Online and what it shows, or when it was last seen.
const status = (device: FrameDevice, layout: FrameLayout) =>
  device.online
    ? `Online, showing ${showingText(layout, device.showing)}`
    : `Offline${device.seenAt ? `, last seen ${displayTime(device.seenAt)}` : ''}`;

const TRUST = {
  authority: "trusts Visor's authority",
  certificate: 'trusts one certificate',
} as const;

// Like "YHK AEEZO · app 2.0.2 · trusts Visor's authority · paired Nov 12".
const details = ({ model, app, trust, pairedAt }: FrameDevice) =>
  [model, app && `app ${app}`, trust && TRUST[trust], `paired ${shortDay(pairedAt)}`].filter(
    (part): part is string => Boolean(part),
  );

const PairedFrame: FC<{ device: FrameDevice; layout: FrameLayout }> = ({ device, layout }) => {
  const [confirming, setConfirming] = useState(false);
  const revoke = useRevokeFrame();

  return (
    <li className="sp-where">
      <span className="sp-where-icon">
        <Monitor size={20} aria-hidden="true" />
      </span>
      <div className="sp-where-text">
        <FrameName device={device} />
        <div className="sp-where-meta">
          <span className="sp-dot" data-online={device.online ? '' : undefined} />
          {status(device, layout)}
        </div>
        {/* Each part stays whole, so a narrow column wraps between them. */}
        <div className="sp-mono sp-details">
          {details(device).map((part, index) => (
            <Fragment key={part}>
              {index > 0 && ' · '}
              <span>{part}</span>
            </Fragment>
          ))}
        </div>
      </div>
      <MenuTrigger>
        <Button
          className="button button-quiet sp-icon-button"
          aria-label={`More for ${device.name}`}
        >
          <Ellipsis size={18} aria-hidden="true" />
        </Button>
        <Popover className="popover" placement="bottom end">
          <Menu
            aria-label={`More for ${device.name}`}
            onAction={() => {
              revoke.reset();
              setConfirming(true);
            }}
          >
            <MenuItem id="revoke">Revoke…</MenuItem>
          </Menu>
        </Popover>
      </MenuTrigger>
      <ConfirmDialog
        isOpen={confirming}
        onOpenChange={setConfirming}
        title={`Revoke ${device.name}?`}
        confirmLabel="Revoke"
        pendingLabel="Revoking…"
        pending={revoke.isPending}
        error={revoke.error}
        onConfirm={() => revoke.mutate(device.id, { onSuccess: () => setConfirming(false) })}
      >
        <p>The frame stops showing Visor at once. Pairing it again needs a new setup code.</p>
      </ConfirmDialog>
    </li>
  );
};

/** Any signed-in browser, which is always somewhere the frame shows. */
export const Browser: FC = () => {
  const { copied, copy } = useCopy();

  return (
    <li className="sp-where">
      <span className="sp-where-icon">
        <Globe size={20} aria-hidden="true" />
      </span>
      <div className="sp-where-text">
        <div className="sp-where-name">Any signed-in browser</div>
        <div className="sp-where-meta">
          A tablet or a second screen opens the same dashboard at {FRAME_PAGE_PATH}.
        </div>
      </div>
      <Button
        className="button button-quiet"
        onPress={() => copy(new URL(FRAME_PAGE_PATH, location.origin).href)}
      >
        <Copy size={16} aria-hidden="true" />
        {copied ? 'Copied' : 'Copy link'}
      </Button>
    </li>
  );
};

const Voice: FC<{ name: string }> = ({ name }) => (
  <li className="sp-where">
    <span className="sp-where-icon">
      <Mic size={20} aria-hidden="true" />
    </span>
    <div className="sp-where-text">
      <div className="sp-where-name">{name}</div>
      <div className="sp-where-meta">
        When it listens, the frame shows Sentinel. Its ring follows your theme.
      </div>
    </div>
    <RouterLink to="/bot/connectors" className="button button-quiet">
      Home Assistant
      <ChevronRight size={16} aria-hidden="true" />
    </RouterLink>
  </li>
);

/** The paired frames, any signed-in browser, and the voice satellites that wake the frame. */
export const WhereItShows: FC<{ view: FrameSettingsView }> = ({ view }) => (
  <div className="sp-where-list" data-setting-id="frame.devices">
    <h2 className="sp-h2 sp-h2-small">Where it shows</h2>
    <ul>
      {view.devices.map((device) => (
        <PairedFrame key={device.id} device={device} layout={view.layout} />
      ))}
      <Browser />
      {view.voice.map((satellite) => (
        <Voice key={satellite.name} name={satellite.name} />
      ))}
    </ul>
  </div>
);

const SetupCode: FC<FrameSetupCreated> = ({ setup, expiresAt, command, ca }) => {
  const [expired, setExpired] = useState(() => expiresAt <= Date.now());

  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, expiresAt - Date.now()));

    return () => window.clearTimeout(timeout);
  }, [expiresAt]);

  if (expired)
    return <p role="status">This setup code has expired. Make a new one to pair a frame.</p>;

  return (
    <div className="frame-setup">
      <CopyCode
        label="Setup command"
        code={command}
        description="Run it on the computer the frame is plugged into over USB, with adb installed."
      />
      <CopyCode
        label="Setup code"
        code={setup}
        description={`Works once. Expires ${displayTime(new Date(expiresAt).toISOString())}.${
          ca
            ? ` The frame trusts Visor's certificate authority ${shortFingerprint(ca)}, so a renewed certificate needs no new code.`
            : ''
        }`}
      />
    </div>
  );
};

/** Pair a frame: a one-time setup code and the command that hands it to the frame. */
export const PairFrame: FC<{ lan: boolean }> = ({ lan }) => {
  const setup = useCreateFrameSetup();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        className="button button-primary"
        data-setting-id="frame.pair"
        onPress={() => {
          setOpen(true);

          if (lan) setup.mutate();
        }}
      >
        Pair a frame
      </Button>
      <ModalOverlay
        className="confirm-overlay dialog-overlay"
        isOpen={open}
        onOpenChange={setOpen}
        isDismissable
      >
        <Modal className="confirm-modal dialog-modal frame-pair-modal">
          <Dialog>
            <Heading slot="title">Pair a frame</Heading>
            {!lan && (
              <p>
                Turn on LAN sharing to pair a frame. The frame reaches Visor over your network by
                its address.
              </p>
            )}
            {setup.isPending && <p role="status">Making a setup code…</p>}
            {setup.error && <ErrorNotice>{errorText(setup.error)}</ErrorNotice>}
            {setup.data && <SetupCode key={setup.data.setup} {...setup.data} />}
            <div className="confirm-actions">
              <Button className="button" autoFocus onPress={() => setOpen(false)}>
                Done
              </Button>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </>
  );
};

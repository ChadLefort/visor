import { isLoopbackHost } from '@visor/shared/network';
import { shortFingerprint } from '@visor/shared/sharing/certificates';
import {
  hostnameOf,
  LOCAL_SUFFIX,
  NAME_PREFIX,
  networkHostname,
  SHORT_NAME,
} from '@visor/shared/sharing/network-names';
import type { AuthorityChange, SharingView } from '@visor/shared/sharing/sharing';
import { SHARING_WORDS } from '@visor/shared/sharing/sharing-words';
import { errorText } from '@visor/ui/api';
import { IconButton, Input } from '@visor/ui/controls/controls';
import { useCopy } from '@visor/ui/controls/useCopy';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { toast } from '@visor/ui/toasts/toast';
import {
  Check,
  ChevronRight,
  CircleCheck,
  Copy,
  Network,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';
import { use, useId, useState } from 'react';
import type { FC } from 'react';
import {
  Button,
  Disclosure,
  DisclosurePanel,
  Label,
  SwitchButton,
  SwitchField,
  Text,
  TextField,
} from 'react-aria-components';

import { HelpTip } from '~/web/settings/HelpTip';
import { useDesktopBridge } from '~/web/shared/desktop-bridge';

import { SettingsDraftContext } from '../draft-context';
import { useRememberCounts, useRememberedCount } from '../remembered-counts';
import { AddPhoneDialog } from './AddPhoneDialog';
import { INSTANCE_COUNT_KEYS } from './count-keys';
import { SharedBones } from './LinkSkeleton';
import { useNetworkName } from './network-name';
import type { NameStatus } from './network-name';
import { useConfirmAuthority, useSetSharing, useSharing, useTrustOnThisMac } from './sharing-hooks';
import { TrustMacDialog } from './TrustMacDialog';

const DEFAULT_PORT = '3141';

const portOf = (url: string | undefined) => {
  if (!url || !URL.canParse(url)) return DEFAULT_PORT;

  return new URL(url).port || DEFAULT_PORT;
};

const withHostname = (url: string, hostname: string) => {
  const next = new URL(url);

  next.hostname = hostname;

  return next.origin;
};

const machine = (view: SharingView) =>
  view.publishing === 'bonjour' ? 'this Mac' : 'this machine';

const useSettingsDraft = () => {
  const draft = use(SettingsDraftContext);

  if (!draft) throw new Error('Sharing settings need the Settings draft.');

  return draft;
};

const NameCheck: FC<{ status: NameStatus; onUse: (name: string) => void }> = ({
  status,
  onUse,
}) => {
  if (status.kind === 'invalid') {
    return (
      <span className="settings-share-check" data-tone="danger">
        Not a valid name
      </span>
    );
  }

  if (status.kind === 'available') {
    return (
      <span className="settings-share-check" data-tone="ok">
        <CircleCheck size={16} aria-hidden="true" />
        Available
      </span>
    );
  }

  if (status.kind === 'checking') return <span className="settings-share-check">Checking…</span>;

  if (status.kind === 'unchecked') {
    return <span className="settings-share-check">Couldn't check the name</span>;
  }

  const { suggestion } = status;

  return (
    <span className="settings-share-check" data-tone="danger">
      {suggestion
        ? `Taken by another device, try ${NAME_PREFIX}${suggestion}`
        : 'Taken by another device'}
      {suggestion && (
        <Button className="button button-quiet" onPress={() => onUse(suggestion)}>
          Use {NAME_PREFIX}
          {suggestion}
        </Button>
      )}
    </span>
  );
};

const renamedAddress = (view: SharingView, name: string) => {
  if (!SHORT_NAME.test(name)) return '';

  if (view.ownAddress) return ' Then have your proxy send the new name as its Host and Origin.';

  return view.url && hostnameOf(view.url) === view.hostname
    ? ` Others will reach ${machine(view)} at ${withHostname(view.url, networkHostname(name))}.`
    : '';
};

const OwnCertificateName: FC<{ view: SharingView }> = ({ view }) => (
  <>
    <TextField
      className="field"
      value={view.hostname}
      isDisabled
      data-setting-id="instances.networkName"
    >
      <Label>Network name</Label>
      <div className="settings-share-name">
        <Input />
      </div>
      <Text slot="description">{SHARING_WORDS.ownCertificate}</Text>
    </TextField>
    <Advertising view={view} />
  </>
);

const NetworkName: FC<{ view: SharingView }> = ({ view }) => {
  const { sharing, props } = useSettingsDraft();
  const field = useNetworkName(view, sharing);

  if (view.certificate === 'own') return <OwnCertificateName view={view} />;

  return (
    <>
      <TextField
        className="field"
        value={field.name}
        onChange={field.type}
        isDisabled={props.disabled || Boolean(view.nameLocked)}
        autoComplete="off"
        data-setting-id="instances.networkName"
      >
        <div className="settings-control-help">
          <Label>Network name</Label>
          {view.nameLocked && (
            <HelpTip label="How to change a locked network name">
              Linked instances reach {machine(view)} by this name, so renaming it would cut them
              off. To rename it, choose Leave under Linked instances, rename and save, then link
              again.
            </HelpTip>
          )}
        </div>
        <div className="settings-share-name">
          <div className="settings-share-affix">
            <span aria-hidden="true">{NAME_PREFIX}</span>
            <Input spellCheck={false} />
            <span aria-hidden="true">{LOCAL_SUFFIX}</span>
          </div>
          <span role="status">
            {field.editing && <NameCheck status={field.status} onUse={field.use} />}
          </span>
        </div>
        {field.editing && (
          <Text slot="description">
            Lower case letters, numbers and dashes.{renamedAddress(view, field.name)}
          </Text>
        )}
        {view.nameLocked && <Text slot="description">{view.nameLocked}</Text>}
      </TextField>
      {!field.editing && <Advertising view={view} />}
    </>
  );
};

const Advertising: FC<{ view: SharingView }> = ({ view }) => {
  const { copied, copy } = useCopy();

  if (view.state === 'starting') return <p className="settings-share-status">Starting…</p>;

  if (view.state !== 'advertising' || !view.url) return null;

  return (
    <p className="settings-share-status" role="status">
      <span>Others reach {machine(view)} at</span>
      <a href={view.url} className="settings-share-url" target="_blank" rel="noreferrer">
        {view.url}
      </a>
      <IconButton label={copied ? 'Copied' : 'Copy address'} onPress={() => copy(view.url ?? '')}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </IconButton>
      {view.authority && (
        <span className="settings-share-fingerprint">
          Certificate {shortFingerprint(view.authority)}
        </span>
      )}
    </p>
  );
};

const AuthorityChangeNotice: FC<{ change: AuthorityChange }> = ({ change }) => {
  const confirm = useConfirmAuthority();
  const words = SHARING_WORDS.authority;
  const holder = hostnameOf(change.holder);
  const [before, after = ''] = words.changed.split('{fingerprint}');

  return (
    <div className="notice notice-warning settings-trust-notice" role="note">
      <ShieldAlert size={18} aria-hidden="true" />
      <div>
        <p>
          {before?.replace('{holder}', () => holder)}
          <strong>{shortFingerprint(change.fingerprint)}</strong>
          {after.replace('{previous}', () => shortFingerprint(change.previous))}
        </p>
        <p>{words.check.replace('{holder}', () => holder)}</p>
      </div>
      <Button
        className="button"
        isDisabled={confirm.isPending}
        onPress={() => confirm.mutate({ fingerprint: change.fingerprint })}
      >
        {words.take}
      </Button>
    </div>
  );
};

const OwnAddress: FC<{ view: SharingView }> = ({ view }) => {
  const { sharing, props } = useSettingsDraft();
  const [open, setOpen] = useState(Boolean(view.ownAddress));
  const saved = view.ownAddress ?? null;
  const typed = sharing.edits.address;
  const address = typed === undefined ? (saved ?? '') : (typed ?? '');

  return (
    <Disclosure isExpanded={open} onExpandedChange={setOpen} style={{ display: 'contents' }}>
      <div className="settings-share-disclosure settings-share-divided">
        <Button slot="trigger" className="button button-quiet">
          <ChevronRight size={16} aria-hidden="true" data-open={open || undefined} />
          Use my own address instead
        </Button>
      </div>
      <DisclosurePanel>
        {open && (
          <div className="settings-share-own">
            <TextField
              className="field field-mono"
              value={address}
              onChange={(value) => sharing.change('address', value.trim() || null, saved)}
              isDisabled={props.disabled}
              autoComplete="off"
              data-setting-id="instances.ownAddress"
            >
              <Label>Address</Label>
              <Input placeholder="https://visor.home.lan" />
              <Text slot="description">
                {view.addressFromGroup
                  ? `Your linked instances reach ${machine(view)} here, so it stays while it's linked.`
                  : `Nearby Visors and new phones get this instead of ${view.usualHost}.`}{' '}
                Point your proxy at port {portOf(view.url)} on {machine(view)}.
              </Text>
            </TextField>
            {saved && !view.addressFromGroup && typed !== null && (
              <div className="settings-actions">
                <Button
                  className="button"
                  onPress={() => sharing.change('address', null, saved)}
                  isDisabled={props.disabled}
                >
                  Go back to {view.usualHost}
                </Button>
              </div>
            )}
          </div>
        )}
      </DisclosurePanel>
    </Disclosure>
  );
};

const Phones: FC<{ view: SharingView }> = ({ view }) => {
  const [adding, setAdding] = useState(false);

  return (
    <div className="settings-share-row settings-share-divided">
      <span className="settings-switch-label">
        <strong>Phones and browsers</strong>
        <span>
          {view.phones === 0
            ? 'No trusted devices yet'
            : `${view.phones} trusted ${view.phones === 1 ? 'device' : 'devices'}`}
        </span>
      </span>
      <Button className="button" onPress={() => setAdding(true)}>
        <Smartphone size={16} aria-hidden="true" />
        Add a phone
      </Button>
      {adding && <AddPhoneDialog onClose={() => setAdding(false)} />}
    </div>
  );
};

const WslNotice: FC<{ onConnect: () => void }> = ({ onConnect }) => (
  <div className="notice notice-warning settings-trust-notice" role="note">
    <Network size={18} aria-hidden="true" />
    <div>
      <p>Other devices can't reach this Visor yet, because it runs in WSL.</p>
      <p>Visor can connect WSL to your network.</p>
    </div>
    <Button className="button" onPress={onConnect}>
      Connect to your network
    </Button>
  </div>
);

const Shared: FC<{ view: SharingView }> = ({ view }) => {
  const connectNetwork = useDesktopBridge()?.connectNetwork;

  return (
    <>
      {connectNetwork && <WslNotice onConnect={connectNetwork} />}
      {view.authorityChange && <AuthorityChangeNotice change={view.authorityChange} />}
      <NetworkName view={view} />
      {view.certificate === 'visor' && view.state === 'advertising' && <Phones view={view} />}
      {view.problem && view.state !== 'advertising' && <ErrorNotice>{view.problem}</ErrorNotice>}
      {view.publishing === 'none' && !connectNetwork && (
        <p className="settings-section-description">
          This machine can't advertise its name. Install Avahi, or give it a name in your local DNS.
        </p>
      )}
      <OwnAddress view={view} />
    </>
  );
};

const onThisMachine = () => typeof location !== 'undefined' && isLoopbackHost(location.hostname);

const failed = (enabled: boolean) => ({
  onError: (error: unknown) =>
    toast.error(enabled ? "Couldn't share on this network" : "Couldn't stop sharing", { error }),
});

const TrustNotice: FC = () => {
  const trust = useTrustOnThisMac();

  return (
    <div className="notice notice-warning settings-trust-notice" role="note">
      <ShieldAlert size={18} aria-hidden="true" />
      <div>
        <p>Browsers on this Mac warn about Visor's addresses until it trusts them.</p>
        <p>macOS asks for your password or Touch ID once.</p>
      </div>
      <Button className="button" isDisabled={trust.isPending} onPress={() => trust.mutate()}>
        Trust on this Mac
      </Button>
    </div>
  );
};

const useSharedShape = (view: SharingView | undefined) => {
  const shared = Boolean(view?.available && view.enabled);
  const wasShared = useRememberedCount(INSTANCE_COUNT_KEYS.sharingShared, 0) > 0;
  const hadPhones = useRememberedCount(INSTANCE_COUNT_KEYS.sharingPhones, 0) > 0;

  useRememberCounts(
    view && {
      [INSTANCE_COUNT_KEYS.sharingShared]: Number(shared),
      [INSTANCE_COUNT_KEYS.sharingPhones]: Number(
        view.certificate === 'visor' && view.state === 'advertising',
      ),
    },
  );

  return { shared, wasShared, hadPhones };
};

export const SharingSettings: FC = () => {
  const title = useId();
  const sharing = useSharing();
  const turn = useSetSharing();
  const trust = useTrustOnThisMac();
  const [explaining, setExplaining] = useState(false);
  const view = sharing.data;
  const askMac = view?.macTrust === 'untrusted' && onThisMachine();
  const { shared, wasShared, hadPhones } = useSharedShape(view);

  const turnOn = (trusting: boolean) => {
    setExplaining(false);
    turn.mutate(
      { enabled: true },
      {
        ...failed(true),
        onSuccess: () => {
          if (trusting) trust.mutate();
        },
      },
    );
  };

  return (
    <section
      className="settings-subsection"
      id="sharing"
      data-setting-id="instances.sharing"
      aria-labelledby={title}
    >
      <div className="settings-share-head">
        <h3 id={title}>Share on this network</h3>
        <SwitchField
          aria-label="Share on this network"
          isSelected={turn.isPending ? Boolean(turn.variables.enabled) : Boolean(view?.enabled)}
          isDisabled={!view?.available || turn.isPending}
          onChange={(enabled) => {
            if (enabled && askMac) setExplaining(true);
            else if (enabled) turnOn(false);
            else turn.mutate({ enabled }, failed(enabled));
          }}
        >
          <SwitchButton className="switch">
            <span className="switch-track" aria-hidden="true" />
          </SwitchButton>
        </SwitchField>
      </div>
      <p className="settings-section-description">
        {view?.available === false
          ? 'Only the Visor app and a backend started with backend:start can share.'
          : `Devices on your home network can reach ${view ? machine(view) : 'this machine'}, after signing in.`}
      </p>
      {sharing.error && <ErrorNotice>{errorText(sharing.error)}</ErrorNotice>}
      {view?.enabled && askMac && !trust.isPending && <TrustNotice />}
      {view && shared && <Shared view={view} />}
      {!view && !sharing.error && wasShared && <SharedBones phones={hadPhones} />}
      <TrustMacDialog
        isOpen={explaining}
        onNotNow={() => turnOn(false)}
        onContinue={() => turnOn(true)}
      />
    </section>
  );
};

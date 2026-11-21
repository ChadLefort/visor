import { useDebouncedValue } from '@tanstack/react-pacer/debouncer';
import { type SharingView, SHORT_NAME } from '@visor/shared/sharing';
import { errorText } from '@visor/ui/api';
import { Button, IconButton, Input } from '@visor/ui/controls';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { toast } from '@visor/ui/toast';
import { useCopy } from '@visor/ui/useCopy';
import { Check, ChevronRight, CircleCheck, Copy, Radio, Smartphone } from 'lucide-react';
import { type FC, useId, useState } from 'react';
import { Label, Switch, Text, TextField } from 'react-aria-components';

import { AddPhoneDialog } from './AddPhoneDialog';
import {
  useNameCheck,
  useSetNetworkName,
  useSetOwnAddress,
  useSetSharing,
  useSharing,
  useTrustOnThisMac,
} from './sharing-hooks';
import { TrustMacDialog } from './TrustMacDialog';

const NAME_WAIT = 400;

const machine = (view: SharingView) =>
  view.publishing === 'bonjour' ? 'this Mac' : 'this machine';

type NameStatusProps = {
  name: string;
  current: string;
  check: ReturnType<typeof useNameCheck>;
  settled: string;
  onUse: (name: string) => void;
};

// Checked as the owner types; this instance's own name is always its own.
const NameStatus: FC<NameStatusProps> = ({ name, current, check, settled, onUse }) => {
  if (!SHORT_NAME.test(name))
    return (
      <span className="settings-share-check" data-tone="danger">
        Not a valid name
      </span>
    );

  if (name === current || (check.data?.available && settled === name))
    return (
      <span className="settings-share-check" data-tone="ok">
        <CircleCheck size={16} aria-hidden="true" />
        Available
      </span>
    );

  if (settled !== name || check.isFetching)
    return <span className="settings-share-check">Checking…</span>;

  if (check.error) return <span className="settings-share-check">Couldn't check the name</span>;

  const suggestion = check.data?.suggestion;

  return (
    <span className="settings-share-check" data-tone="danger">
      {suggestion ? `Taken by another device, try visor-${suggestion}` : 'Taken by another device'}
      {suggestion && (
        <Button className="button button-quiet" onPress={() => onUse(suggestion)}>
          Use visor-{suggestion}
        </Button>
      )}
    </span>
  );
};

const NetworkName: FC<{ view: SharingView }> = ({ view }) => {
  const [draft, setDraft] = useState<string>();
  const rename = useSetNetworkName();
  const name = draft ?? view.name;
  const own = view.certificate === 'own';
  const [settled] = useDebouncedValue(name, { wait: NAME_WAIT });
  const check = useNameCheck(settled, view.name);

  // Saves a name the check found free, like the one it offered; a taken one stays a draft.
  const save = (next: string, free: boolean) => {
    setDraft(next);

    if (next === view.name || !SHORT_NAME.test(next) || !free) return;

    rename.mutate(
      { name: next },
      {
        onSuccess: () => setDraft(undefined),
        onError: (error) => toast.error(`Couldn't change the network name`, { error }),
      },
    );
  };

  const typedFree = settled === name && check.data?.available === true;

  return (
    <TextField
      className="field"
      value={own ? view.hostname : name}
      onChange={(value) => setDraft(value.toLowerCase())}
      onBlur={() => save(name, typedFree)}
      onKeyDown={(event) => {
        if (event.key === 'Enter') save(name, typedFree);
      }}
      isDisabled={own || rename.isPending}
      autoComplete="off"
      data-setting-id="instances.networkName"
      data-setting-field
    >
      <Label>Network name</Label>
      <div className="settings-share-name">
        {own ? (
          <Input />
        ) : (
          <div className="settings-share-affix">
            <span aria-hidden="true">visor-</span>
            <Input spellCheck={false} />
            <span aria-hidden="true">.local</span>
          </div>
        )}
        {!own && (
          <span role="status">
            <NameStatus
              name={name}
              current={view.name}
              check={check}
              settled={settled}
              onUse={(suggestion) => save(suggestion, true)}
            />
          </span>
        )}
      </div>
      <Text slot="description">
        {own
          ? "Named by your own certificate in the profile's credentials/tls folder."
          : 'Lower case letters, numbers and dashes.'}
      </Text>
    </TextField>
  );
};

const Advertising: FC<{ view: SharingView }> = ({ view }) => {
  const { copied, copy } = useCopy();

  if (view.state === 'starting') return <p className="settings-share-status">Starting…</p>;

  if (view.state !== 'advertising' || !view.url) return null;

  return (
    <p className="settings-share-status" role="status">
      <Radio size={16} aria-hidden="true" className="settings-share-signal" />
      <span>Advertising at</span>
      <a href={view.url} className="settings-share-url" target="_blank" rel="noreferrer">
        {view.url}
      </a>
      <IconButton label={copied ? 'Copied' : 'Copy address'} onPress={() => copy(view.url ?? '')}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </IconButton>
    </p>
  );
};

const OwnAddress: FC<{ view: SharingView }> = ({ view }) => {
  const [open, setOpen] = useState(Boolean(view.ownAddress));
  const [draft, setDraft] = useState<string>();
  const change = useSetOwnAddress();
  const panel = useId();
  const address = draft ?? view.ownAddress ?? '';

  const save = (next: string | null) =>
    change.mutate(
      { address: next },
      {
        onSuccess: () => setDraft(undefined),
        onError: (error) => toast.error("Couldn't change the address", { error }),
      },
    );

  return (
    <>
      <div className="settings-share-disclosure">
        <Button
          className="button button-quiet"
          aria-expanded={open}
          aria-controls={panel}
          onPress={() => setOpen(!open)}
        >
          <ChevronRight size={16} aria-hidden="true" data-open={open || undefined} />
          Use my own address instead
        </Button>
        {!open && <span>For a reverse proxy, like nginx.</span>}
      </div>
      {open && (
        <div id={panel} className="settings-share-own">
          <TextField
            className="field field-mono"
            value={address}
            onChange={setDraft}
            onBlur={() => {
              if (draft !== undefined && draft !== (view.ownAddress ?? ''))
                save(draft.trim() || null);
            }}
            isDisabled={change.isPending}
            autoComplete="off"
            data-setting-id="instances.ownAddress"
            data-setting-field
          >
            <Label>Address</Label>
            <Input placeholder="https://visor.home.lan" />
            <Text slot="description">
              Nearby Visors and new phones get this instead of {view.hostname}. Point your proxy at
              port 3141 on {machine(view)}.
            </Text>
          </TextField>
          {change.error && <ErrorNotice>{errorText(change.error)}</ErrorNotice>}
          {view.ownAddress && (
            <div className="settings-actions">
              <Button className="button" onPress={() => save(null)} isDisabled={change.isPending}>
                Go back to {view.hostname}
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  );
};

const Phones: FC<{ view: SharingView }> = ({ view }) => {
  const [adding, setAdding] = useState(false);

  return (
    <div className="settings-share-row">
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

const Shared: FC<{ view: SharingView }> = ({ view }) => (
  <>
    <NetworkName view={view} />
    <Advertising view={view} />
    {view.certificate === 'visor' && view.state === 'advertising' && <Phones view={view} />}
    {view.problem && view.state !== 'advertising' && <ErrorNotice>{view.problem}</ErrorNotice>}
    {view.publishing === 'none' && (
      <p className="settings-section-description">
        This machine can't advertise its name. Install Avahi, or give it a name in your local DNS.
      </p>
    )}
    <OwnAddress view={view} />
  </>
);

// Only the Mac the page is open on can ask its own keychain.
const onThisMachine = () =>
  typeof location !== 'undefined' &&
  (location.hostname === '127.0.0.1' || location.hostname === 'localhost');

const failed = (enabled: boolean) => ({
  onError: (error: unknown) =>
    toast.error(enabled ? "Couldn't share on this network" : "Couldn't stop sharing", { error }),
});

const TrustRow: FC = () => {
  const trust = useTrustOnThisMac();

  return (
    <div className="settings-share-row">
      <span className="settings-switch-label">
        <strong>This Mac</strong>
        <span>Browsers here warn about Visor's certificates until this Mac trusts them.</span>
      </span>
      <Button
        className="button"
        isDisabled={trust.isPending}
        onPress={() =>
          trust.mutate(undefined, {
            onError: (error) => toast.error("Couldn't trust Visor on this Mac", { error }),
          })
        }
      >
        Trust on this Mac
      </Button>
    </div>
  );
};

/**
 * Sharing on the home network, inside Instances. Saves as it goes, like Linked instances, since
 * the listener lives in the backend rather than in the settings draft.
 */
export const SharingSettings: FC = () => {
  const title = useId();
  const sharing = useSharing();
  const turn = useSetSharing();
  const trust = useTrustOnThisMac();
  const [explaining, setExplaining] = useState(false);
  const view = sharing.data;
  const askMac = view?.macTrust === 'untrusted' && onThisMachine();

  const turnOn = (trusting: boolean) => {
    setExplaining(false);
    turn.mutate(
      { enabled: true },
      {
        ...failed(true),
        onSuccess: () => {
          if (trusting)
            trust.mutate(undefined, {
              onError: (error) => toast.error("Couldn't trust Visor on this Mac", { error }),
            });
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
        <Switch
          className="switch"
          aria-label="Share on this network"
          isSelected={turn.isPending ? Boolean(turn.variables.enabled) : Boolean(view?.enabled)}
          isDisabled={!view?.available || turn.isPending}
          onChange={(enabled) => {
            if (enabled && askMac) setExplaining(true);
            else if (enabled) turnOn(false);
            else turn.mutate({ enabled }, failed(enabled));
          }}
        >
          <span className="switch-track" aria-hidden="true" />
        </Switch>
      </div>
      {/* One line either way, so the section keeps its height as it loads. */}
      <p className="settings-section-description">
        {view?.available === false
          ? 'Only the Visor app and a backend started with backend:start can share.'
          : `Phones, browsers and other Visors on your home network can reach ${view ? machine(view) : 'this machine'}. They still sign in.`}
      </p>
      {sharing.error && <ErrorNotice>{errorText(sharing.error)}</ErrorNotice>}
      {view?.available && view.enabled && <Shared view={view} />}
      {view?.enabled && askMac && !trust.isPending && <TrustRow />}
      <TrustMacDialog
        isOpen={explaining}
        onNotNow={() => turnOn(false)}
        onContinue={() => turnOn(true)}
      />
    </section>
  );
};

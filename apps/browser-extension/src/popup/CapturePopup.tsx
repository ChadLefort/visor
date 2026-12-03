import { Button, IconButton } from '@visor/ui/controls/controls';
import { useTabFocus } from '@visor/ui/controls/tab-focus';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import {
  ArrowRight,
  Camera,
  CircleCheck,
  Globe,
  Info,
  LoaderCircle,
  Monitor,
  MonitorOff,
  MousePointer2,
  RefreshCw,
  ShieldAlert,
  TriangleAlert,
} from 'lucide-react';
import type { FC } from 'react';

import { conversationTitle } from '../protocol';
import type { Binding } from '../protocol';
import { AgentControl } from './AgentControl';
import { ConversationChoice, InstanceChoice } from './ConversationChoice';
import { PairingForm } from './PairingForm';
import { errorMessage, useCapture, useForget, usePairing } from './state';

type Pairing = NonNullable<ReturnType<typeof usePairing>['data']>;

type Capture = ReturnType<typeof useCapture>;

type CaptureSectionProps = { capture: Capture };

type ConnectionProps = { host: string; binding?: Binding; instance?: string };

const Connection: FC<ConnectionProps> = ({ host, binding, instance }) => (
  <div className={binding ? 'card connection' : 'connection'}>
    <p className="connection-source">
      <Globe size={16} aria-hidden="true" />
      <span>
        This tab (<span className="mono">{host}</span>)
      </span>
    </p>
    {binding && (
      <p className="connection-destination">
        <ArrowRight size={16} aria-hidden="true" />
        <span className="sr-only">to</span>
        <span>
          <strong>{conversationTitle(binding.title)}</strong>
          <span className="secondary"> · {instance}</span>
        </span>
      </p>
    )}
  </div>
);

type CaptureActionsProps = { capture: Capture; tabId: number };

const CaptureActions: FC<CaptureActionsProps> = ({ capture, tabId }) => {
  const { state, busy, command, notice, actionError, pendingAction } = capture;

  return (
    <div className="capture-actions">
      <p className="capture-warning">
        <ShieldAlert size={18} aria-hidden="true" />
        <span>Captures aren’t redacted. Check for sensitive information.</span>
      </p>
      {state.picking && <p role="status">Choose an element on the page. Esc cancels.</p>}
      <div className="actions">
        <Button
          className="button button-primary"
          isDisabled={busy || state.picking}
          onPress={() => command({ action: 'capture', tabId })}
        >
          {pendingAction === 'capture' ? (
            'Capturing…'
          ) : (
            <>
              <Camera size={17} aria-hidden="true" /> Capture page
            </>
          )}
        </Button>
        <Button
          className="button"
          isDisabled={busy || state.picking}
          onPress={() => command({ action: 'pick', tabId })}
        >
          {pendingAction === 'pick' ? (
            'Picking…'
          ) : (
            <>
              <MousePointer2 size={17} aria-hidden="true" /> Pick element
            </>
          )}
        </Button>
      </div>
      {notice && (
        <p className="capture-result" role="status">
          <CircleCheck size={18} aria-hidden="true" />
          <span>{notice}</span>
        </p>
      )}
      {actionError && <ErrorNotice>{errorMessage(actionError)}</ErrorNotice>}
    </div>
  );
};

const Connected: FC<CaptureSectionProps> = ({ capture }) => {
  const { state, source, busy, instances, command } = capture;
  const binding = state.binding;

  if (!binding || !source) return null;

  const host = new URL(source.origin).host;
  const instance = instances.find((item) => item.url === binding.origin)?.name;

  return (
    <section className="connected" aria-label="Connected conversation">
      <Connection
        host={host}
        binding={binding}
        instance={instance ?? new URL(binding.origin).host}
      />
      <CaptureActions capture={capture} tabId={source.tabId} />
      <AgentControl
        tabId={source.tabId}
        queryKey={capture.stateKey}
        state={state.control}
        conversation={conversationTitle(binding.title)}
        host={host}
      />
      <Button
        className="button button-quiet"
        isDisabled={busy}
        onPress={() => command({ action: 'disconnect', tabId: source.tabId })}
      >
        Change conversation
      </Button>
    </section>
  );
};

type CaptureDestinationProps = CaptureSectionProps & { pairedOrigin: string };

const CaptureDestination: FC<CaptureDestinationProps> = ({ capture, pairedOrigin }) => {
  const { source, error, actionError, origin, conversations, instances, finding, busy, command } =
    capture;

  return (
    <section className="destination-choice" aria-label="Capture destination">
      {source && <Connection host={new URL(source.origin).host} />}
      <div className="instance-picker">
        <InstanceChoice
          instances={instances}
          origin={origin}
          pairedOrigin={pairedOrigin}
          disabled={busy}
          onChange={capture.chooseInstance}
        />
        <IconButton
          label="Refresh instances and conversations"
          isDisabled={finding || busy}
          onPress={capture.refresh}
        >
          <RefreshCw size={17} aria-hidden="true" />
        </IconButton>
      </div>
      {finding && !conversations && (
        <p className="pending" role="status">
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
          Finding conversations…
        </p>
      )}
      {conversations && (
        <ConversationChoice
          key={origin}
          conversations={conversations.conversations}
          receivers={conversations.receivers}
          disabled={busy || !source}
          connect={(target, receiverId) => {
            if (source) {
              command({
                action: 'connect',
                tabId: source.tabId,
                origin: target.origin,
                key: target.key,
                receiverId,
              });
            }
          }}
        />
      )}
      {actionError && <ErrorNotice>{errorMessage(actionError)}</ErrorNotice>}
      {!finding && instances.length === 0 && !error && (
        <p className="secondary">No instances available. Keep Visor running and refresh.</p>
      )}
    </section>
  );
};

const CaptureBody: FC<CaptureDestinationProps> = ({ capture, pairedOrigin }) => {
  if (capture.unavailable) {
    return (
      <p className="source-unavailable" role="status">
        <Info size={18} aria-hidden="true" />
        <span>{capture.unavailable}</span>
      </p>
    );
  }

  if (capture.state.binding) return <Connected capture={capture} />;

  return <CaptureDestination capture={capture} pairedOrigin={pairedOrigin} />;
};

type CapturePanelProps = { pairing: Pairing; forget: ReturnType<typeof useForget> };

const CapturePanel: FC<CapturePanelProps> = ({ pairing, forget }) => {
  const capture = useCapture(pairing.id);
  const { error, offline } = capture;
  const DesktopIcon = offline ? MonitorOff : Monitor;

  return (
    <>
      <div className="capture-body">
        <CaptureBody capture={capture} pairedOrigin={pairing.origin} />
        {error && <ErrorNotice>{errorMessage(error)}</ErrorNotice>}
      </div>
      <footer className="desktop-connection">
        <DesktopIcon size={16} aria-hidden="true" />
        <span>
          Paired with {pairing.name}
          {offline && <span className="desktop-offline"> · Offline</span>}
        </span>
        <Button
          className="button button-quiet"
          isDisabled={forget.isPending}
          onPress={() => forget.mutate()}
        >
          Disconnect
        </Button>
      </footer>
    </>
  );
};

type PairingErrorProps = {
  error: unknown;
  retry: () => void;
  forget: ReturnType<typeof useForget>;
};

const PairingError: FC<PairingErrorProps> = ({ error, retry, forget }) => (
  <div className="capture-body">
    <ErrorNotice>{errorMessage(error)}</ErrorNotice>
    <div className="actions">
      <Button className="button" isDisabled={forget.isPending} onPress={retry}>
        Try again
      </Button>
      <Button className="button" isDisabled={forget.isPending} onPress={() => forget.mutate()}>
        Reconnect
      </Button>
    </div>
  </div>
);

export const CapturePopup: FC = () => {
  useTabFocus();

  const pairing = usePairing();
  const forget = useForget();

  return (
    <main aria-label="Visor">
      <header className="capture-header">
        <MascotMark />
      </header>
      {pairing.isPending && (
        <p className="pending capture-body" role="status">
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
          Connecting to desktop…
        </p>
      )}
      {pairing.error && (
        <PairingError
          error={pairing.error}
          retry={() => {
            void pairing.refetch();
          }}
          forget={forget}
        />
      )}
      {forget.error && (
        <div className="capture-body">
          <div className="notice notice-warning" role="alert">
            <TriangleAlert size={17} aria-hidden="true" />
            <div>{errorMessage(forget.error)}</div>
            <Button className="text-button" onPress={() => forget.reset()}>
              Dismiss
            </Button>
          </div>
        </div>
      )}
      {pairing.data && (
        <CapturePanel key={pairing.data.id} pairing={pairing.data} forget={forget} />
      )}
      {pairing.data === null && (
        <div className="capture-body">
          <PairingForm />
        </div>
      )}
    </main>
  );
};

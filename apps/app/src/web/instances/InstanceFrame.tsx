import { useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';

import { closeOpenSheets } from '~/web/dashboard/sheet/sheet-registry';

import {
  activeMessage,
  displayedFrameUrl,
  dropInstance,
  framable,
  framedPage,
  frameUnavailable,
  heardFrom,
  inInstanceFrame,
  insetsMessage,
  insetsRequest,
  insetsRequestNavigates,
  installedApp,
  measureInsets,
  navigateMessage,
  noteFramePage,
  resumeInstance,
  switchPage,
  switchRequest,
  useFramedState,
} from './frame';
import type { FramedInstance } from './frame';
import { InstanceRecovery } from './InstanceRecovery';
import { openedAtHome, readResume, rememberInstance, rememberInstancePage } from './recovery';
import { switchInstance, useListedInstancesState, useSwitchingInstance } from './useInstances';
import type { InstanceChoice } from './useInstances';

import './assets/instances.css';

type Instances = readonly InstanceChoice[];

const useResumeInstance = (instances: Instances) => {
  const resumed = useRef(false);

  useEffect(() => {
    if (resumed.current || !installedApp() || inInstanceFrame() || !openedAtHome()) return;

    const { instance } = readResume();

    if (!instance || !framable(instance.url)) {
      resumed.current = true;

      return;
    }

    if (!instances.some((choice) => choice.url === instance.url && !choice.current)) return;

    resumed.current = true;
    resumeInstance(instance.url, instance.page);
  }, [instances]);
};

const useDropRemovedFrames = (mounted: readonly string[], instances: Instances, ready: boolean) => {
  useEffect(() => {
    if (!ready) return;

    const listed = new Set(instances.map((instance) => instance.url));

    for (const url of mounted) {
      if (!listed.has(url)) dropInstance(url);
    }
  }, [mounted, instances, ready]);
};

const useHostOutOfReach = (container: RefObject<HTMLDivElement | null>, covered: boolean) => {
  useEffect(() => {
    if (!covered) return;

    const host = [...document.body.children].filter(
      (element) => !element.contains(container.current) && !element.matches('script'),
    );

    for (const element of host) element.setAttribute('inert', '');

    return () => {
      for (const element of host) element.removeAttribute('inert');
    };
  }, [container, covered]);
};

type FrameSlotProps = {
  entry: FramedInstance;
  visible: boolean;
  showRecovery: boolean;
  name: string;
  insetsRef: RefObject<HTMLDivElement | null>;
  instances: Instances;
};

const useFrameSlotBridge = (
  entry: FramedInstance,
  visible: boolean,
  insetsRef: RefObject<HTMLDivElement | null>,
  instances: Instances,
) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const lastNav = useRef(0);
  const router = useRouter();
  const { url } = entry;

  // A frame's own insets are always zero, so it's told this app's once it asks, and again whenever
  // they change.
  const sendInsets = useEffectEvent(() => {
    if (frame.current?.contentWindow && insetsRef.current) {
      frame.current.contentWindow.postMessage(insetsMessage(measureInsets(insetsRef.current)), url);
    }
  });

  const sendActive = useEffectEvent((shown: boolean) => {
    frame.current?.contentWindow?.postMessage(activeMessage(shown), url);
  });

  const onMessage = useEffectEvent((event: MessageEvent) => {
    if (event.origin !== url || event.source !== frame.current?.contentWindow) return;

    const navigates = insetsRequestNavigates(event.data);

    heardFrom(url, navigates ? true : undefined);

    if (insetsRequest(event.data)) {
      sendInsets();
      sendActive(visible);

      return;
    }

    const page = framedPage(event.data);

    if (page) {
      noteFramePage(url, page);

      if (visible) rememberInstance(url, page);
      else rememberInstancePage(url, page);

      return;
    }

    if (!visible) return;

    const target = switchRequest(event.data);

    if (target && instances.some((instance) => instance.url === target)) {
      const next = switchPage(event.data);
      const openHere = (here: string) => void router.navigate({ href: here });

      // The framed page already said yes, so one that doesn't answer gets the recovery screen.
      void switchInstance(target, next === '/' ? undefined : next, undefined, openHere).then(
        (answered) => {
          if (!answered) resumeInstance(target, next);
        },
      );
    }
  });

  useEffect(() => {
    window.addEventListener('message', onMessage);

    return () => window.removeEventListener('message', onMessage);
  }, [url]);

  useEffect(() => {
    if (!visible) return;

    // The keyboard zeroes the bottom inset, which changes the measuring box's size.
    const observer = new ResizeObserver(() => sendInsets());

    if (insetsRef.current) observer.observe(insetsRef.current, { box: 'border-box' });

    return () => observer.disconnect();
  }, [visible, insetsRef]);

  useEffect(() => {
    if (entry.state !== 'ready') return;

    sendActive(visible);

    if (visible) {
      sendInsets();
      frame.current?.focus();
    }
  }, [visible, entry.state]);

  const pending = entry.pendingNavigation;

  useEffect(() => {
    if (!pending || entry.state !== 'ready' || pending.seq <= lastNav.current) return;

    lastNav.current = pending.seq;
    frame.current?.contentWindow?.postMessage(navigateMessage(pending.page), url);
  }, [pending, entry.state, url]);

  return frame;
};

const FrameSlot: FC<FrameSlotProps> = ({
  entry,
  visible,
  showRecovery,
  name,
  insetsRef,
  instances,
}) => {
  const frame = useFrameSlotBridge(entry, visible, insetsRef, instances);
  // Which opening has loaded: until then the frame holds a blank light page, which a dark app
  // shows as a white flash, so the app's own background shows instead.
  const [loaded, setLoaded] = useState<number>();

  return (
    <div className="instance-frame" data-visible={visible || undefined} inert={!visible}>
      {visible && entry.state !== 'offline' && (
        <div className="instance-frame-bar" aria-hidden="true" />
      )}
      {/* A whole Visor app with its own sign-in, scripts, forms and popups, from an instance
          the owner added, so any sandbox would only break it. */}
      {/* oxlint-disable-next-line react-doctor/iframe-missing-sandbox */}
      <iframe
        ref={frame}
        key={entry.opened}
        src={`${entry.url}${entry.src}`}
        title={name}
        allow="microphone; clipboard-write"
        data-loaded={loaded === entry.opened || undefined}
        onLoad={(event) => {
          setLoaded(entry.opened);

          if (visible) event.currentTarget.focus();
        }}
        onError={() => frameUnavailable(entry.url, entry.opened)}
      />
      {showRecovery && (
        <InstanceRecovery url={entry.url} page={entry.page} loading={entry.state === 'loading'} />
      )}
    </div>
  );
};

export const InstanceFrame: FC = () => {
  const framedState = useFramedState();
  const { active, mounted, frames } = framedState;
  const { listed: instances, ready } = useListedInstancesState();
  const switching = useSwitchingInstance();
  const container = useRef<HTMLDivElement>(null);
  const insets = useRef<HTMLDivElement>(null);

  useResumeInstance(instances);
  useDropRemovedFrames(mounted, instances, ready);

  const displayed = displayedFrameUrl(framedState);
  const covered = displayed !== null;

  // A phone's sidebar is a modal above everything, the frame included, so it closes as the other
  // instance shows; left open, the next tap would land on it instead.
  useEffect(() => {
    if (covered) closeOpenSheets();
  }, [covered, displayed]);

  useHostOutOfReach(container, covered);

  const entries = mounted.flatMap((url) => (frames[url] ? [frames[url]] : []));

  if (!entries.length && !switching) return null;

  return (
    <div ref={container} className="instance-frames">
      <div ref={insets} className="instance-frame-insets" aria-hidden="true" />
      {switching && <div className="instance-switch-bar" aria-hidden="true" />}
      {entries.map((entry) => (
        <FrameSlot
          key={entry.url}
          entry={entry}
          visible={entry.url === displayed}
          showRecovery={
            entry.url === active &&
            (entry.state === 'offline' || (entry.state === 'loading' && entry.cover))
          }
          name={
            instances.find((instance) => instance.url === entry.url)?.name ??
            new URL(entry.url).host
          }
          insetsRef={insets}
          instances={instances}
        />
      ))}
    </div>
  );
};

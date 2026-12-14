import { useRouter } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { FC, RefObject } from 'react';

import { closeOpenSheets } from '~/web/dashboard/sheet/sheet-registry';

import {
  activeMessage,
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
  warmFrameCovers,
} from './frame';
import type { FramedInstance } from './frame';
import { InstanceRecovery } from './InstanceRecovery';
import { openedAtHome, readResume, rememberInstance, rememberInstancePage } from './recovery';
import { switchInstance, useListedInstances, useSwitchingInstance } from './useInstances';

import './assets/instances.css';

type Instances = ReturnType<typeof useListedInstances>;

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

const useDropRemovedFrames = (mounted: readonly string[], instances: Instances) => {
  useEffect(() => {
    if (!instances.length) return;

    const listed = new Set(instances.map((instance) => instance.url));

    for (const url of mounted) {
      if (!listed.has(url)) dropInstance(url);
    }
  }, [mounted, instances]);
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
  active: boolean;
  name: string;
  insetsRef: RefObject<HTMLDivElement | null>;
  instances: Instances;
};

const useFrameSlotBridge = (
  entry: FramedInstance,
  active: boolean,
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
      sendActive(active);

      return;
    }

    const page = framedPage(event.data);

    if (page) {
      noteFramePage(url, page);

      if (active) rememberInstance(url, page);
      else rememberInstancePage(url, page);

      return;
    }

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
    if (!active) return;

    // The keyboard zeroes the bottom inset, which changes the measuring box's size.
    const observer = new ResizeObserver(() => sendInsets());

    if (insetsRef.current) observer.observe(insetsRef.current, { box: 'border-box' });

    return () => observer.disconnect();
  }, [active, insetsRef]);

  useEffect(() => {
    if (entry.state !== 'ready') return;

    sendActive(active);

    if (active) {
      sendInsets();
      frame.current?.focus();
    }
  }, [active, entry.state]);

  const pending = entry.pendingNavigation;

  useEffect(() => {
    if (!pending || entry.state !== 'ready' || pending.seq <= lastNav.current) return;

    lastNav.current = pending.seq;
    frame.current?.contentWindow?.postMessage(navigateMessage(pending.page), url);
  }, [pending, entry.state, url]);

  return frame;
};

const FrameSlot: FC<FrameSlotProps> = ({ entry, active, name, insetsRef, instances }) => {
  const frame = useFrameSlotBridge(entry, active, insetsRef, instances);
  // Which opening has loaded: until then the frame holds a blank light page, which a dark app
  // shows as a white flash, so the app's own background shows instead.
  const [loaded, setLoaded] = useState<number>();
  const visible = active && warmFrameCovers(entry);

  const showRecovery =
    active && (entry.state === 'offline' || (entry.state === 'loading' && entry.cover));

  return (
    <div
      className="instance-frame"
      data-visible={visible || undefined}
      data-ready={entry.state === 'ready' || undefined}
      inert={!visible}
    >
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
  const { active, mounted, frames } = useFramedState();
  const instances = useListedInstances();
  const switching = useSwitchingInstance();
  const container = useRef<HTMLDivElement>(null);
  const insets = useRef<HTMLDivElement>(null);

  useResumeInstance(instances);
  useDropRemovedFrames(mounted, instances);

  const activeEntry = active ? (frames[active] ?? null) : null;
  const covered = warmFrameCovers(activeEntry);

  // A phone's sidebar is a modal above everything, the frame included, so it closes as the other
  // instance shows; left open, the next tap would land on it instead.
  useEffect(() => {
    if (covered) closeOpenSheets();
  }, [covered, active]);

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
          active={entry.url === active}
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

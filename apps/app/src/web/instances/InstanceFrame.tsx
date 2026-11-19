import { useRouter } from '@tanstack/react-router';
import { isSafeNext } from '@visor/shared/link';
import { type FC, type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react';

import { closeOpenSheets } from '@/web/dashboard/sheet/sheet-registry';

import {
  framedPage,
  frameUnavailable,
  heardFrom,
  inInstanceFrame,
  insetsMessage,
  insetsRequest,
  installedApp,
  measureInsets,
  resumeInstance,
  showInstance,
  switchPage,
  switchRequest,
  useFramedInstance,
} from './frame';
import { InstanceRecovery } from './InstanceRecovery';
import { openedAtHome, readResume, rememberInstance } from './recovery';
import { switchInstance, useListedInstances } from './useInstances';

import './assets/instances.css';

type Instances = ReturnType<typeof useListedInstances>;

// Talks with the framed page: it asks for this app's insets and to switch to another instance.
const useFrameMessages = (url: string | undefined, instances: Instances) => {
  const frame = useRef<HTMLIFrameElement>(null);
  const insets = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // A frame's own insets are always zero, so it's told this app's once it asks, and again whenever
  // they change.
  const sendInsets = useEffectEvent(() => {
    if (url && frame.current?.contentWindow && insets.current)
      frame.current.contentWindow.postMessage(insetsMessage(measureInsets(insets.current)), url);
  });

  const onMessage = useEffectEvent((event: MessageEvent) => {
    if (event.origin !== url || event.source !== frame.current?.contentWindow) return;

    heardFrom(url);

    if (insetsRequest(event.data)) {
      sendInsets();

      return;
    }

    const page = framedPage(event.data);

    if (page) {
      rememberInstance(url, page);

      return;
    }

    const target = switchRequest(event.data);

    if (target && instances.some((instance) => instance.url === target)) {
      const page = switchPage(event.data);

      // This instance is still loaded behind the frame, so it shows again at once and opens the
      // page in place, rather than loading the whole app again.
      if (target === window.location.origin) {
        showInstance(null);

        if (page !== '/' && isSafeNext(page)) void router.navigate({ href: page });

        return;
      }

      // The framed page already said yes, so one that doesn't answer gets the recovery screen.
      void switchInstance(target, page).then((answered) => {
        if (!answered) resumeInstance(target, page);
      });
    }
  });

  useEffect(() => {
    if (!url) return;

    window.addEventListener('message', onMessage);

    // The keyboard zeroes the bottom inset, which changes the measuring box's size.
    const observer = new ResizeObserver(() => sendInsets());

    if (insets.current) observer.observe(insets.current, { box: 'border-box' });

    return () => {
      window.removeEventListener('message', onMessage);
      observer.disconnect();
    };
  }, [url]);

  return { frame, insets };
};

// Opened fresh, the app goes back to the instance it last showed, once the instance list says it's
// still one of the owner's.
const useResumeInstance = (instances: Instances) => {
  const resumed = useRef(false);

  useEffect(() => {
    if (resumed.current || !installedApp() || inInstanceFrame() || !openedAtHome()) return;

    const { instance } = readResume();

    if (!instance) {
      resumed.current = true;

      return;
    }

    if (!instances.some((choice) => choice.url === instance.url && !choice.current)) return;

    resumed.current = true;
    resumeInstance(instance.url, instance.page);
  }, [instances]);
};

// The app behind the frame stays out of reach, so Tab and its keys can't act on a hidden page.
const useHostOutOfReach = (frame: RefObject<HTMLIFrameElement | null>, opened?: number) => {
  useEffect(() => {
    if (opened === undefined) return;

    const host = [...document.body.children].filter(
      (element) => !element.contains(frame.current) && !element.matches('script'),
    );

    for (const element of host) element.setAttribute('inert', '');

    return () => {
      for (const element of host) element.removeAttribute('inert');
    };
  }, [frame, opened]);
};

/** Another instance, full screen inside the installed app, until its switcher comes back here. */
export const InstanceFrame: FC = () => {
  const framed = useFramedInstance();
  const url = framed?.url;
  const instances = useListedInstances();
  const { frame, insets } = useFrameMessages(url, instances);

  useResumeInstance(instances);

  // A phone's sidebar is a modal above everything, the frame included, so it closes as the other
  // instance shows; left open, the next tap would land on it instead.
  const opened = framed?.opened;
  // Which opening has loaded: until then the frame holds a blank light page, which a dark app
  // shows as a white flash, so the app's own background shows instead.
  const [loaded, setLoaded] = useState<number>();

  useEffect(() => {
    if (opened !== undefined) closeOpenSheets();
  }, [opened]);

  useHostOutOfReach(frame, framed?.opened);

  if (!framed || !url) return null;

  const name = instances.find((instance) => instance.url === url)?.name ?? new URL(url).host;

  return (
    <div className="instance-frame">
      <div ref={insets} className="instance-frame-insets" aria-hidden="true" />
      {/* A whole Visor app with its own sign-in, scripts, forms and popups, from an instance
          the owner added, so any sandbox would only break it. */}
      {/* oxlint-disable-next-line react-doctor/iframe-missing-sandbox */}
      <iframe
        ref={frame}
        key={framed.opened}
        src={`${url}${framed.page}`}
        title={name}
        allow="microphone; clipboard-write"
        data-loaded={loaded === framed.opened || undefined}
        onLoad={(event) => {
          setLoaded(framed.opened);
          event.currentTarget.focus();
        }}
        onError={() => frameUnavailable(url, framed.opened)}
      />
      {framed.state !== 'ready' && (
        <InstanceRecovery url={url} page={framed.page} loading={framed.state === 'loading'} />
      )}
    </div>
  );
};

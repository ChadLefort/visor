import { FRAME_PAGE_PATH } from '@visor/shared/frame';
import { useEffect, useState } from 'react';

import { tabView, type View } from './active/view';
import { RingGate } from './camera/RingGate';
import { useLayout } from './data/layout';
import { store, useFrame } from './data/store';
import { leaveDashboard } from './data/visits';
import { Idle } from './idle/Idle';
import { useNightClock } from './idle/useNightClock';
import { loadActive } from './lazy';
import { isKiosk } from './stage';
import { idleWait } from './time/schedule';
import { Dim } from './ui/Dim';
import { Sentinel } from './ui/Sentinel';
import { useModule } from './useModule';
import { VoiceGate } from './voice/VoiceGate';

/** Back to the photos after this long without a touch. */

// Where the owner signs in: the app shows its sign-in on any page and stays there, so the frame
// asks it to come back here once signed in.
const SIGN_IN = `/?return=${encodeURIComponent(FRAME_PAGE_PATH)}`;

const PairScreen = ({ failed }: { failed: boolean }) => (
  <main className="pair">
    <Sentinel size={128} />
    <h1>Pair this frame from Visor, Settings, Frame</h1>
    <p>
      {failed
        ? "This setup code didn't work. Make a new one in Visor, Settings, Frame, and set up the frame with it."
        : 'Visor gives you a setup code there for this frame.'}
    </p>
  </main>
);

/** The page in someone's browser, without Visor's session: signing in shows the frame. */
const SignInScreen = () => (
  <main className="pair" aria-label="Sign in">
    <Sentinel size={128} />
    <a className="button is-primary" href={SIGN_IN}>
      Sign in to Visor
    </a>
    <p className="pair-note">Setting up a wall frame? Pair it from Visor, Settings, Frame.</p>
  </main>
);

/**
 * While active, any touch restarts the wait; untouched for the owner's `idleAfter` (a minute by
 * default, or until the night hours on Never) the frame goes back to the photos. A change to it or
 * to the night hours restarts the wait at once. Only Stay awake, from the quick controls, holds the
 * dashboard awake, and the wait starts again once it ends.
 */
const useIdleReturn = (active: boolean, onIdle: () => void) => {
  const layout = useLayout();

  // Read as Visor sends it; a layout from before the setting has none and waits the default.
  const idleAfter =
    'idleAfter' in layout && typeof layout.idleAfter === 'number' ? layout.idleAfter : undefined;

  const night = useFrame('night');
  const awake = useFrame('awake') !== undefined;

  useEffect(() => {
    const wait = () => idleWait(idleAfter, night, new Date());
    const first = wait();

    // Never, with no night hours to end it: it stays until the photos button.
    if (!active || awake || first === undefined) return undefined;

    let timer = setTimeout(onIdle, first);

    const touched = () => {
      clearTimeout(timer);
      timer = setTimeout(onIdle, wait() ?? first);
    };

    document.addEventListener('pointerdown', touched, { capture: true, passive: true });

    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', touched, { capture: true });
    };
  }, [active, awake, onIdle, idleAfter, night]);
};

/** Stay awake ends on its own after its hour, unless it was ended or started again since. */
const useAwakeEnd = () => {
  const awake = useFrame('awake');

  useEffect(() => {
    if (awake === undefined) return undefined;

    const timer = setTimeout(
      () => {
        if (store.get('awake') === awake) store.set('awake', undefined);
      },
      Math.max(0, awake - Date.now()),
    );

    return () => clearTimeout(timer);
  }, [awake]);
};

export const App = () => {
  const connection = useFrame('connection');
  const pairing = useFrame('pairing');
  // A wake opens the owner's first tab; the hidden dashboard waits on it.
  const first = tabView(useLayout().tabs[0]?.id ?? 'today');

  // Stay awake kept through a reload opens on its tabs, unless the night clock was asked for.
  const [view, setView] = useState<View | undefined>(() =>
    store.get('awake') === undefined || store.get('nightNow') ? undefined : first,
  );

  const active = useModule(loadActive, view !== undefined);
  const visible = view !== undefined && active !== undefined;
  const dark = useNightClock();

  const goIdle = () => {
    leaveDashboard();
    setView(undefined);
  };

  useIdleReturn(view !== undefined, goIdle);
  useAwakeEnd();

  if (pairing === 'failed') return <PairScreen failed />;

  // A frame's kiosk asks to be paired; a browser asks its owner to sign in.
  if (connection.state === 'unpaired')
    return isKiosk() ? <PairScreen failed={false} /> : <SignInScreen />;

  // The dashboard renders once its code is in and stays mounted and laid out, invisible under the
  // photos while idle, so a tap only paints it. Nothing in it ticks faster than the minute, and an
  // invisible subtree isn't painted; mounting it on the tap would cost every effect and
  // subscription, and showing it from `display: none` its whole layout, in the tap's frame.
  return (
    <>
      {active && (
        <div className={visible ? 'active-host' : 'active-host is-hidden'}>
          <active.Active view={view ?? first} shown={visible} onView={setView} onIdle={goIdle} />
        </div>
      )}
      {/* Before the idle screen, whose widgets step aside for the docked voice panel. */}
      <VoiceGate full={visible} />
      {!visible && (
        <Idle
          onWake={() => {
            // The night clock asked for from the quick controls lasts until this touch.
            store.set('nightNow', undefined);
            setView(first);
          }}
        />
      )}
      <Dim dark={dark && !visible} />
      <RingGate />
    </>
  );
};

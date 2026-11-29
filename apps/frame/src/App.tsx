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
import { Mascot } from './ui/Mascot';
import { useModule } from './useModule';
import { VoiceGate } from './voice/VoiceGate';

// Where the owner signs in: the app shows its sign-in on any page and stays there, so the frame
// asks it to come back here once signed in.
const SIGN_IN = `/?return=${encodeURIComponent(FRAME_PAGE_PATH)}`;

const PairScreen = ({ failed }: { failed: boolean }) => (
  <main className="pair">
    <Mascot size={128} />
    <h1>Pair this frame from Visor, Settings, Frame</h1>
    <p>
      {failed
        ? "This setup code didn't work. Make a new one in Visor, Settings, Frame, and set up the frame with it."
        : 'Visor gives you a setup code there for this frame.'}
    </p>
  </main>
);

const SignInScreen = () => (
  <main className="pair" aria-label="Sign in">
    <Mascot size={128} />
    <a className="button is-primary" href={SIGN_IN}>
      Sign in to Visor
    </a>
    <p className="pair-note">Setting up a wall frame? Pair it from Visor, Settings, Frame.</p>
  </main>
);

const useIdleReturn = (active: boolean, onIdle: () => void) => {
  const layout = useLayout();

  const idleAfter =
    'idleAfter' in layout && typeof layout.idleAfter === 'number' ? layout.idleAfter : undefined;

  const night = useFrame('night');
  const awake = useFrame('awake') !== undefined;

  useEffect(() => {
    const wait = () => idleWait(idleAfter, night, new Date());
    const first = wait();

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
  const first = tabView(useLayout().tabs[0]?.id ?? 'today');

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

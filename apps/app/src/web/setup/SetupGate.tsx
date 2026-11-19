import { SCAN_MS } from '@visor/brand/intro';
import { preloadable } from '@visor/ui/preloadable';
import { StartupLoading } from '@visor/ui/ui';
import { type FC, type ReactNode, Suspense, useEffect, useState } from 'react';

import { useSettings } from '@/web/settings/useSettings';

// Setup's steps share Settings' pickers, color ones included, so their code loads only on an
// install that hasn't finished setup.
const SetupPage = preloadable(() => import('./SetupPage').then((module) => module.SetupPage));

// The startup mark scans from the first paint, so its scans count from page load. The intro ends
// as a scan finishes, its eye resting at centre, once at least one whole scan has played.
const introEnd = (now: number) => Math.max(1, Math.ceil(now / SCAN_MS)) * SCAN_MS;

// A fresh install opens on the Visor mark playing through, as the app starts, before setup's first
// step. A rerun from Settings, or reduced motion, goes straight to setup.
const playsIntro = (rerun: boolean) =>
  !rerun && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// The server and the first render both show the mark; once the settings say whether this is a
// rerun, it plays on or ends at once.
const useIntro = (rerun: boolean | undefined) => {
  const [playing, setPlaying] = useState(true);

  useEffect(() => {
    if (rerun === undefined) return;

    const now = performance.now();
    const timer = setTimeout(() => setPlaying(false), playsIntro(rerun) ? introEnd(now) - now : 0);

    return () => clearTimeout(timer);
  }, [rerun]);

  return playing;
};

// The mark stays up while setup's code arrives, as it does while the settings load.
const Setup = () => (
  <Suspense fallback={<StartupLoading label="Connecting to Visor" />}>
    <SetupPage />
  </Suspense>
);

type SetupGateProps = {
  children: ReactNode;
  /** Shown while the settings load, in the shape of the page it opens. */
  pending?: ReactNode;
};

/** Shows setup instead of the workspace until a fresh install's owner finishes it. */
export const SetupGate: FC<SetupGateProps> = ({ children, pending }) => {
  const settings = useSettings();
  const intro = useIntro(settings.data ? settings.data.settings.setupRerun === true : undefined);
  const unfinished = settings.data?.settings.setupComplete === false;

  // Setup's code loads while the intro plays.
  useEffect(() => {
    if (unfinished) void SetupPage.preload();
  }, [unfinished]);

  if (settings.isPending) return pending ?? <StartupLoading label="Connecting to Visor" />;

  // Setup's page shows the error when the settings can't be read.
  if (!settings.data) return <Setup />;

  if (unfinished) return intro ? <StartupLoading label="Starting Visor" /> : <Setup />;

  return children;
};

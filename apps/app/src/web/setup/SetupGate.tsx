import { SCAN_MS } from '@visor/brand/intro';
import { prefersReducedMotion } from '@visor/ui/controls/disclosure-motion';
import { StartupLoading } from '@visor/ui/feedback/ui';
import { preloadable } from '@visor/ui/preloadable';
import { Suspense, useEffect, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { useSettings } from '~/web/settings/useSettings';

// Setup's steps share Settings' pickers, color ones included, so their code loads only on an
// install that hasn't finished setup.
const SetupPage = preloadable(() => import('./SetupPage').then((module) => module.SetupPage));

// The startup mark scans from the first paint, so its scans count from page load. The intro ends
// as a scan finishes, its eye resting at centre, once at least one whole scan has played.
const introEnd = (now: number) => Math.max(1, Math.ceil(now / SCAN_MS)) * SCAN_MS;

const playsIntro = (rerun: boolean) => !rerun && !prefersReducedMotion();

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

const Setup = () => (
  <Suspense fallback={<StartupLoading label="Connecting to Visor" />}>
    <SetupPage />
  </Suspense>
);

type SetupGateProps = {
  children: ReactNode;
  pending?: ReactNode;
};

export const SetupGate: FC<SetupGateProps> = ({ children, pending }) => {
  const settings = useSettings();
  const intro = useIntro(settings.data ? settings.data.settings.setupRerun === true : undefined);
  const unfinished = settings.data?.settings.setupComplete === false;

  useEffect(() => {
    if (unfinished) void SetupPage.preload();
  }, [unfinished]);

  if (settings.isPending) return pending ?? <StartupLoading label="Connecting to Visor" />;

  // Setup's page shows the error when the settings can't be read.
  if (!settings.data) return <Setup />;

  if (unfinished) return intro ? <StartupLoading label="Starting Visor" /> : <Setup />;

  return children;
};

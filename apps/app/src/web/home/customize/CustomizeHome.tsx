import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import type { FC } from 'react';

import { AuthGate } from '@/web/auth/AuthGate';
import { useSettings } from '@/web/settings/useSettings';

import { HomeEditor } from './HomeEditor';
import { TopBar } from './TopBar';
import '@/web/home/assets/home.css';
import '@/web/settings/assets/settings.css';
import '@/web/settings/frame/frame-settings.css';
import '@/web/settings/frame/screens.css';
import './customize-home.css';

// Home's cards read from the settings, which the page asks for itself when opened on its own.
const Loaded: FC = () => {
  const settings = useSettings();

  if (settings.data) return <HomeEditor />;

  if (settings.error)
    return (
      <main className="se-page">
        <ErrorNotice retry={() => void settings.refetch()}>{errorText(settings.error)}</ErrorNotice>
      </main>
    );

  return (
    <div className="se-page hb-page" aria-busy="true">
      <TopBar />
    </div>
  );
};

/**
 * Customize Home: the cards Home can show, Home's grid to place, size and pick them on, and the
 * picked card's settings, or on a phone its cards in order. Each change saves at once.
 */
export const CustomizeHome: FC = () => <AuthGate>{() => <Loaded />}</AuthGate>;

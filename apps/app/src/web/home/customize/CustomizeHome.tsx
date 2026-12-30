import type { FC } from 'react';

import { AuthGate } from '~/web/auth/AuthGate';
import { useSettings } from '~/web/settings/useSettings';
import { QueryErrorNotice } from '~/web/shared/QueryErrorNotice';

import { HomeEditor } from './HomeEditor';
import { TopBar } from './TopBar';
import '~/web/home/assets/home.css';
import '~/web/settings/assets/settings.css';
import '~/web/layout-editor/layout-editor.css';
import './customize-home.css';

const Loaded: FC = () => {
  const settings = useSettings();

  if (settings.data) return <HomeEditor />;

  if (settings.error) {
    return (
      <main className="se-page">
        <QueryErrorNotice query={settings} />
      </main>
    );
  }

  return (
    <div className="se-page hb-page" aria-busy="true">
      <TopBar />
    </div>
  );
};

export const CustomizeHome: FC = () => <AuthGate>{() => <Loaded />}</AuthGate>;

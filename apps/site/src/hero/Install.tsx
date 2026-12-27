import { SITE_ORIGIN } from '@visor/shared/site';
import { CopyButton } from '@visor/ui/controls/controls';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

import type { Platform } from '../download/platform';
import type { Downloads } from '../download/release';
import { usePlatform } from '../download/usePlatform';
import { INSTALL_STEPS, TERMINAL_STEPS, WINDOWS_STEPS } from '../links';

const WINDOWS = 'windows (wsl)';

const Copied = ({ text }: { text: string }) => (
  <>
    <code>{text}</code>
    <CopyButton label="Copy" value={text} />
  </>
);

const Way = ({ id, note, children }: { id: string; note: ReactNode; children: ReactNode }) => (
  <TabPanel id={id}>
    <div className="install-line">{children}</div>
    <p className="install-note">{note}</p>
  </TabPanel>
);

const ownWay = (platform: Platform, downloads: Downloads) => {
  if (platform === 'mac' || platform === 'other') return 'mac';

  if (platform === 'windows') return downloads.windows ? 'windows' : 'mac';

  return 'linux';
};

export const Install = ({ downloads }: { downloads: Downloads }) => {
  const platform = usePlatform();
  const [picked, setPicked] = useState<string>();
  const windows = downloads.windows ? ['windows'] : [];

  return (
    <Tabs
      id="install"
      className="install-tabs"
      selectedKey={picked ?? ownWay(platform, downloads)}
      onSelectionChange={(key) => setPicked(key.toString())}
    >
      <TabList aria-label="How to install">
        {['mac', ...windows, 'linux', 'terminal', 'agent'].map((id) => (
          <Tab key={id} id={id} className="install-tab">
            {id === 'windows' ? WINDOWS : id}
          </Tab>
        ))}
      </TabList>
      <Way
        id="mac"
        note={
          <>
            macos 27, apple silicon. <Link href={INSTALL_STEPS}>install steps ↗</Link>
          </>
        }
      >
        <Copied text="brew install --cask chadlefort/visor/visor" />
      </Way>
      {downloads.windows && (
        <Way
          id="windows"
          note={
            <>
              windows 11, or 10 2004 and newer. unsigned.{' '}
              <Link href={WINDOWS_STEPS}>install steps ↗</Link>
            </>
          }
        >
          <Link href={downloads.windows}>{WINDOWS} ↓</Link>
        </Way>
      )}
      <Way id="linux" note="x86-64. ubuntu 24.04, fedora 42, arch and newer.">
        <Link href={downloads.deb}>ubuntu or debian ↓</Link>
        <Link href={downloads.rpm}>fedora ↓</Link>
        <Link href={downloads.arch}>arch ↓</Link>
      </Way>
      <Way
        id="terminal"
        note={
          <>
            visor without the desktop app. <Link href={TERMINAL_STEPS}>install steps ↗</Link>
          </>
        }
      >
        <Link href={downloads.terminalMac}>mac ↓</Link>
        <Link href={downloads.terminalX64}>linux x86-64 ↓</Link>
        <Link href={downloads.terminalArm64}>linux arm64 ↓</Link>
      </Way>
      <Way id="agent" note="paste it into your coding agent and it sets visor up with you.">
        <Copied text={`Read ${SITE_ORIGIN}/llms.txt, then help me install Visor.`} />
      </Way>
    </Tabs>
  );
};

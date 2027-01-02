import { SITE_ORIGIN } from '@visor/shared/site';
import { CopyButton } from '@visor/ui/controls/controls';
import type { ReactNode } from 'react';
import {
  Link,
  RadioButton,
  RadioField,
  RadioGroup,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from 'react-aria-components';

import { PackageGlyph } from '../download/DownloadButton';
import { INSTALL_WAYS, PACKAGES_OF } from '../download/platform';
import type { InstallWay, Package } from '../download/platform';
import type { Downloads } from '../download/release';
import type { InstallChoice } from '../download/useInstall';
import { INSTALL_STEPS, LINUX_STEPS, TERMINAL_STEPS, WINDOWS_STEPS } from '../links';

const WINDOWS = 'windows (wsl)';

const Copied = ({ text }: { text: string }) => (
  <>
    <code>{text}</code>
    <CopyButton label="Copy" value={text} />
  </>
);

const NAMES: Partial<Record<Package, string>> = {
  deb: 'ubuntu or debian',
  rpm: 'fedora',
  arch: 'arch',
  terminalMac: 'mac',
  terminalX64: 'linux x86-64',
  terminalArm64: 'linux arm64',
};

type PackagesProps = { label: string; way: 'linux' | 'terminal'; install: InstallChoice };

const Packages = ({ label, way, install }: PackagesProps) => {
  const offered: readonly Package[] = PACKAGES_OF[way];

  return (
    <RadioGroup
      aria-label={label}
      className="install-packages"
      value={install.file ?? null}
      onChange={(value) => {
        const file = offered.find((each) => each === value);

        if (file) install.pickFile(file);
      }}
    >
      {offered.map((file) => (
        <RadioField key={file} value={file}>
          <RadioButton className="install-package">
            <PackageGlyph file={file} />
            {NAMES[file]}
          </RadioButton>
        </RadioField>
      ))}
    </RadioGroup>
  );
};

const Way = ({ id, note, children }: { id: InstallWay; note: ReactNode; children: ReactNode }) => (
  <TabPanel id={id}>
    <div className="install-line">{children}</div>
    <p className="install-note">{note}</p>
  </TabPanel>
);

export const Install = ({
  downloads,
  install,
}: {
  downloads: Downloads;
  install: InstallChoice;
}) => {
  const ways = INSTALL_WAYS.filter((way) => way !== 'windows' || downloads.windows);

  return (
    <Tabs
      id="install"
      className="install-tabs"
      selectedKey={install.way}
      onSelectionChange={(key) => {
        const way = ways.find((each) => each === key);

        if (way) install.pickWay(way);
      }}
    >
      <TabList aria-label="How to install">
        {ways.map((id) => (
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
          <Copied text="winget install ChadLefort.Visor" />
        </Way>
      )}
      <Way
        id="linux"
        note={
          <>
            x86-64. ubuntu 24.04, fedora 42, arch and newer.{' '}
            <Link href={LINUX_STEPS}>install steps ↗</Link>
          </>
        }
      >
        <Packages label="Linux package" way="linux" install={install} />
      </Way>
      <Way
        id="terminal"
        note={
          <>
            visor without the desktop app. <Link href={TERMINAL_STEPS}>install steps ↗</Link>
          </>
        }
      >
        <Packages label="Terminal package" way="terminal" install={install} />
      </Way>
      <Way id="agent" note="paste it into your coding agent and it sets visor up with you.">
        <Copied text={`Read ${SITE_ORIGIN}/llms.txt, then help me install Visor.`} />
      </Way>
    </Tabs>
  );
};

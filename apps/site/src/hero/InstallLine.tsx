import { SITE_ORIGIN } from '@visor/shared/site';
import { CopyButton } from '@visor/ui/controls/controls';
import { Tab, TabList, TabPanel, Tabs } from 'react-aria-components';

const WAYS = [
  { id: 'mac', text: 'brew install --cask chadlefort/visor/visor' },
  { id: 'agent', text: `Read ${SITE_ORIGIN}/llms.txt, then help me install Visor.` },
];

export const InstallLine = () => (
  <Tabs className="install-tabs">
    <TabList aria-label="How to install">
      {WAYS.map(({ id }) => (
        <Tab key={id} id={id} className="install-tab">
          {id}
        </Tab>
      ))}
    </TabList>
    {WAYS.map(({ id, text }) => (
      <TabPanel key={id} id={id} className="install-line">
        <code>{text}</code>
        <CopyButton label="Copy" value={text} />
      </TabPanel>
    ))}
  </Tabs>
);

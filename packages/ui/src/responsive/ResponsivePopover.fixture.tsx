import { useState } from 'react';
import { DialogTrigger, Menu, MenuItem, MenuTrigger } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { Button, Input } from '../controls/controls';
import { ResponsivePopover } from './ResponsivePopover';

const Fixture = () => {
  const [value, setValue] = useState('one');

  return (
    <main style={{ padding: 24 }}>
      <DialogTrigger>
        <Button className="button">Edit options</Button>
        <ResponsivePopover
          title="Edit options"
          className="popover"
          dialogClassName="options-dialog"
        >
          {({ close }) => (
            <>
              <Input autoFocus aria-label="Name" />
              <Button className="button" onPress={close}>
                Save options
              </Button>
            </>
          )}
        </ResponsivePopover>
      </DialogTrigger>
      <MenuTrigger>
        <Button className="button" aria-label="Choose version">
          Version {value}
        </Button>
        <ResponsivePopover title="Version" className="popover">
          <Menu
            aria-label="Version"
            selectionMode="single"
            selectedKeys={[value]}
            onAction={(key) => setValue(String(key))}
          >
            {['one', 'two'].map((version) => (
              <MenuItem key={version} id={version}>
                Version {version}
              </MenuItem>
            ))}
          </Menu>
        </ResponsivePopover>
      </MenuTrigger>
      <output>{value}</output>
    </main>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<Fixture />);

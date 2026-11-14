import { Suspense, use, useState } from 'react';
import { Menu, MenuItem } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { Button, Input } from '../controls';
import { BottomSheet } from './BottomSheet';

type LateOptionsProps = { options: Promise<string[]> };

// Options the fixture backend sends after the sheet has opened, as a picker's list can arrive.
const LateOptions = ({ options }: LateOptionsProps) =>
  use(options).map((option) => <p key={option}>{option}</p>);

const loadOptions = () =>
  fetch('/api/options').then((response) => response.json() as Promise<string[]>);

const Fixture = () => {
  const [isOpen, setOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [late, setLate] = useState<Promise<string[]>>();
  const [chosen, setChosen] = useState('');

  return (
    <main style={{ padding: 24 }}>
      <Button className="button" onPress={() => setOpen(true)}>
        Open options
      </Button>
      <Button className="button" onPress={() => setActionsOpen(true)}>
        Open actions
      </Button>
      <Button className="button" onPress={() => setLate(loadOptions())}>
        Open late options
      </Button>
      <BottomSheet
        isOpen={late !== undefined}
        onOpenChange={(open) => {
          if (!open) setLate(undefined);
        }}
        title="Late options"
      >
        <Suspense fallback={<p>Loading options</p>}>
          {late && <LateOptions options={late} />}
        </Suspense>
      </BottomSheet>
      <BottomSheet isOpen={actionsOpen} onOpenChange={setActionsOpen} title="Actions">
        <Menu
          aria-label="Actions"
          onAction={(key) => {
            setChosen(String(key));
            setActionsOpen(false);
          }}
        >
          <MenuItem id="first">First action</MenuItem>
          <MenuItem id="last">Last action</MenuItem>
        </Menu>
      </BottomSheet>
      <output>{chosen}</output>
      <BottomSheet isOpen={isOpen} onOpenChange={setOpen} title="Options">
        <Input aria-label="Search options" />
        {Array.from({ length: 40 }, (_, index) => (
          <p key={index}>Option {index + 1}</p>
        ))}
        <Button className="button" onPress={() => setOpen(false)}>
          Last option
        </Button>
      </BottomSheet>
    </main>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<Fixture />);

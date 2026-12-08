import { useState } from 'react';
import { Button } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

const Fixture = () => {
  const [disabled, setDisabled] = useState(true);
  const [presses, setPresses] = useState(0);

  return (
    <main>
      <Button className="button" isDisabled={disabled} onPress={() => setPresses((n) => n + 1)}>
        Save
      </Button>
      <Button className="button" onPress={() => setDisabled((value) => !value)}>
        Toggle
      </Button>
      <output id="presses">{presses}</output>
    </main>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<Fixture />);

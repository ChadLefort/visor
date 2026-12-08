import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/typography.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { UnitNumberField } from './UnitNumberField';

export const UnitNumberFields = () => {
  const [minutes, setMinutes] = useState(5);

  return (
    <main>
      <UnitNumberField
        label="Time limit"
        unit={{ one: 'minute', other: 'minutes' }}
        value={minutes}
        onChange={setMinutes}
        minValue={1}
        maxValue={60}
        step={1}
        steppers
        description="Scripts stop after this long."
      />
      <output id="saved">{minutes}</output>
      <UnitNumberField
        label="Keep chats"
        unit={{ one: 'day', other: 'days' }}
        description="0 keeps them."
        defaultValue={0}
        minValue={0}
        maxValue={3650}
        step={1}
        steppers
        validationBehavior="aria"
        validate={(days) => (days > 365 ? 'A year at most.' : null)}
      />
      <UnitNumberField label="Retry after" unit="seconds" defaultValue={30} steppers isDisabled />
    </main>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<UnitNumberFields />);

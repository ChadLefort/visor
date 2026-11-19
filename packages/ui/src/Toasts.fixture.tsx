import { useState } from 'react';
import { Dialog, DialogTrigger, Heading, ModalOverlay } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import './assets/styles/styles.css';
import './assets/styles/typography.css';
import './assets/styles/tokens.css';
import './assets/styles/components.css';
import './assets/confirm-dialog.css';

import { Button, Modal } from './controls';
import { toast, toastQueue } from './toast';
import { Toasts } from './Toasts';

const raiseError = () =>
  toast.error("Couldn't save PROJ-7", {
    detail: 'The server said the ticket moved on.',
    action: { label: 'Try again', onPress: () => {} },
  });

// Each press counts and raises a toast, or closes the newest, so quick presses land as one comes or
// goes.
const Counter = () => {
  const [count, setCount] = useState(0);

  return (
    <>
      <Button
        className="button"
        onPress={() => {
          setCount((value) => value + 1);
          toast.show(`Counted PROJ-${count + 1}`);
        }}
      >
        Count and raise
      </Button>
      <Button
        className="button"
        onPress={() => {
          setCount((value) => value + 1);
          toast.close(toastQueue.visibleToasts[0]?.key ?? '');
        }}
      >
        Count and close
      </Button>
      <output>{count}</output>
    </>
  );
};

// A pinned bar like the app's, which sets how far toasts keep below it the same way.
const Fixture = () => (
  <>
    <style>{':root { --toast-inset-top: calc(52px + var(--space-4)); }'}</style>
    <header style={{ position: 'sticky', top: 0, height: 52 }} data-topbar>
      Top bar
    </header>
    <main id="main-content" tabIndex={-1} style={{ padding: 24, display: 'flex', gap: 12 }}>
      <Button className="button" onPress={() => toast.show('Dismissed PROJ-8')}>
        Dismiss
      </Button>
      <Button className="button" onPress={raiseError}>
        Save
      </Button>
      <DialogTrigger>
        <Button className="button">Edit</Button>
        <ModalOverlay className="confirm-overlay" isDismissable>
          <Modal className="confirm-modal">
            <Dialog aria-labelledby="edit-heading">
              <Heading id="edit-heading" slot="title">
                Edit PROJ-7
              </Heading>
              <Button className="button" onPress={raiseError}>
                Save in dialog
              </Button>
            </Dialog>
          </Modal>
        </ModalOverlay>
      </DialogTrigger>
      <Counter />
    </main>
    <Toasts />
  </>
);

const root = document.getElementById('root');

if (root) createRoot(root).render(<Fixture />);

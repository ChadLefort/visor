import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import './tokens.css';
import './motion.css';

const Fixture = () => {
  const [page, setPage] = useState(1);
  const [presses, setPresses] = useState(0);

  const turnPage = () =>
    document.startViewTransition({
      update: () => flushSync(() => setPage((value) => value + 1)),
      types: ['page'],
    });

  return (
    <>
      <nav>
        <button type="button" onClick={turnPage}>
          Next page
        </button>
        <button type="button" onClick={() => setPresses((value) => value + 1)}>
          Count
        </button>
        <output>{presses}</output>
      </nav>
      <main id="main-content">Page {page}</main>
    </>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<Fixture />);

import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import '../assets/styles/styles.css';
import '../assets/styles/tokens.css';
import '../assets/styles/components.css';

import { MascotHero } from './MascotHero';
import { SplashEye } from './SplashEye';

const middle = {
  position: 'fixed',
  inset: 0,
  display: 'grid',
  placeItems: 'center',
  pointerEvents: 'none',
} as const;

const Start = () => {
  const [home, setHome] = useState(false);
  const [covered, setCovered] = useState(true);

  return (
    <>
      <button type="button" onClick={() => setHome(true)}>
        Home is ready
      </button>
      <button type="button" onClick={() => setCovered(false)}>
        Uncover
      </button>
      {home && (
        <div className="home" style={{ display: 'grid', width: 200, height: 200 }}>
          <MascotHero className="home-eye" />
        </div>
      )}
      {covered && (
        <div style={middle}>
          <SplashEye />
        </div>
      )}
    </>
  );
};

const root = document.getElementById('root');

if (root) createRoot(root).render(<Start />);

import './pause-motion.css';

import { Pause, Play } from 'lucide-react';
import { useStore } from 'zustand';

import { motion } from './useStill';

export const PauseMotion = () => {
  const paused = useStore(motion, (state) => state.paused);
  const Icon = paused ? Play : Pause;

  return (
    <button
      type="button"
      className="pause-motion"
      aria-label={paused ? 'Play animations' : 'Pause animations'}
      onClick={() => motion.setState({ paused: !paused })}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
};

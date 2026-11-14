/**
 * Runs `run` now and whenever the window's focused or the page shows again, unless it's hidden, so
 * whatever went quiet in the background comes back. Returns what stops it.
 */
export const whileVisible = (run: () => void) => {
  const visible = () => {
    if (!document.hidden) run();
  };

  visible();
  window.addEventListener('focus', visible);
  document.addEventListener('visibilitychange', visible);

  return () => {
    window.removeEventListener('focus', visible);
    document.removeEventListener('visibilitychange', visible);
  };
};

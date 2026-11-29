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
